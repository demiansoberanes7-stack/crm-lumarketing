"use client";

import { useRemembered } from "@/lib/remembered";
import { Loading } from "@/components/ui/loading";
import { useTapAway } from "@/lib/use-tap-away";
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { AddButton } from "@/components/ui/add-button";
import { Button } from "@/components/ui/button";
import { LoadError } from "@/components/load-error";
import { useEvents } from "@/components/use-events";
import {
  dayLabelFullISO,
  monthStartISO,
  rangeForView,
  rangeLabel,
  shiftISO,
  toneFor,
  type AgendaView,
} from "@/lib/agenda/view-model";
import { CalendarGrid, type GridBlock, type GridFreeSlot } from "@/components/agenda/calendar-grid";
import {
  AgendaForm,
  type AgendaWeeklyHours,
  type AgendaPreset,
  type NewBookingDraft,
} from "@/components/agenda/agenda-form";
import { MonthMini } from "@/components/agenda/month-mini";
import { AgendaList } from "@/components/agenda/agenda-list";
import { PageHeader } from "@/components/page-header";
import { useIsPhone } from "@/components/use-is-phone";
import { DayList, type DayListItem } from "@/components/agenda/day-list";
import { ArchivedBookings } from "@/components/agenda/archived-bookings";
import { BookingDetail } from "@/components/agenda/booking-detail";
import { STATUS_LABEL } from "@/components/agenda/labels";
import type { BookingDto, SlotDto } from "@/lib/agenda/dto";
import { FOLLOW_UP_SAVED } from "@/lib/outcomes";
import { addDaysISO } from "@/lib/time/slots";
import { ModuleSearch } from "@/components/module-search";
import { matchesAllTerms } from "@/lib/search";
import {
  CALENDAR_FILTER_TYPES,
  activityTypeLabel,
  type ActivityTypeId,
} from "@/lib/agenda/activity-types";

/**
 * 015 · A3 — Citas como calendario, no como lista.
 *
 * La pantalla siempre fue la lista de `listBookings`; aquí manda la rejilla y la
 * lista pasa a ser el resumen del rango. Todo lo que se lee y se escribe sigue
 * siendo el mismo contrato de `/api/bookings` y `/api/calendar/availability`:
 * esta pieza solo los junta, y **refresca lista y disponibilidad después de cada
 * operación** — si no, el hueco que acabas de llenar seguiría ofreciéndose y la
 * siguiente cita nacería encimada.
 *
 * El fetch vive aquí y en ningún hijo: un solo lugar que sepa qué es «guardar» y
 * qué es «volver a leer» es lo que impide que tres componentes distintos crean
 * que refrescarles toca a ellos.
 */

const VIEWS: { id: AgendaView; label: string }[] = [
  { id: "month", label: "Mes" },
  { id: "week", label: "Semana" },
  { id: "day", label: "Día" },
];

type ErrorResponse = {
  error?: { code?: string; message?: string };
  slots?: SlotDto[];
};

async function readFailure(response: Response | null, endpoint: string): Promise<string> {
  if (!response) return `${endpoint}: sin respuesta del servidor (error de red o conexión).`;
  const data = await response.clone().json().catch(() => null) as ErrorResponse | null;
  const code = data?.error?.code ? ` · ${data.error.code}` : "";
  const message = data?.error?.message ? `: ${data.error.message}` : "";
  const correlationId = response.headers.get("x-correlation-id");
  const reference = correlationId ? ` ID de diagnóstico: ${correlationId}.` : "";
  return `${endpoint} respondió ${response.status}${code}${message}.${reference}`;
}

type CalendarTask = {
  id: string;
  projectId: string | null;
  projectName: string | null;
  title: string;
  estado: string;
  priority: string | null;
  assigneeName: string | null;
  dueDate: string | null;
  startAt: string | null;
  endAt: string | null;
  dayIso: string;
  startMinutes: number;
  endMinutes: number;
  activityType?: ActivityTypeId;
};

/** Calendario con su cabecera. En el teléfono se agenda desde el día elegido, sin botón arriba. */
export function BookingsClient() {
  const [formOpen, setFormOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<number>();
  const [filtering, setFiltering] = useState(false);
  return (
    <div className="flex h-full flex-col">
      <PageHeader
        module="Operación · Citas"
        title="Calendario"
        phoneExtras
        phoneActive={filtering}
      >
        <ModuleSearch className="mt-3" value={query} onChange={setQuery} placeholder="Buscar cita, contacto o fecha…" resultCount={found} />
      </PageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        <BookingsBoard formOpen={formOpen} setFormOpen={setFormOpen} query={query} onFound={setFound} onFilter={setFiltering} />
      </div>
    </div>
  );
}

function BookingsBoard({ formOpen, setFormOpen, query, onFound, onFilter }: {
  formOpen: boolean;
  setFormOpen: (open: boolean) => void;
  query: string;
  onFound: (count: number) => void;
  onFilter: (active: boolean) => void;
}) {
  const phone = useIsPhone();
  const [chosenView, setView] = useState<AgendaView>("month");
  // El teléfono muestra una lista del mes: semana y día no aportan nada ahí.
  const view: AgendaView = phone ? "month" : chosenView;
  // Día ISO alrededor del cual se pinta. Se siembra con la fecha del navegador
  // y se corrige con el `today` que devuelve el servidor (zona del negocio).
  const [anchor, setAnchor] = useState(() => new Date().toISOString().slice(0, 10));
  const [timezone, setTimezone] = useState("America/Tijuana");
  const [weeklyHours, setWeeklyHours] = useState<AgendaWeeklyHours>({});
  const [today, setToday] = useState("");
  const [maxDaysAhead, setMaxDaysAhead] = useState(7);
  const [activityFilter, setActivityFilter] = useState<ActivityTypeId | "all">("all");
  /** La vista con la que se abre el calendario: es la que se enseña al regresar. */
  const onToday = activityFilter === "all" && (!today || anchor === today);
  const [bookings, setBookings] = useRemembered<BookingDto[] | null>("citas", null, onToday);
  const [calendarTasks, setCalendarTasks] = useRemembered<CalendarTask[]>("citas-tareas", [], onToday);
  const [upcomingBookings, setUpcomingBookings] = useRemembered<BookingDto[] | null>("citas-proximas", null);
  const [upcomingFailed, setUpcomingFailed] = useState(false);
  const [slots, setSlots] = useState<SlotDto[]>([]);
  const [listFailed, setListFailed] = useState(false);
  const [listFailureDetail, setListFailureDetail] = useState("");
  const [availFailed, setAvailFailed] = useState(false);
  const [availFailureDetail, setAvailFailureDetail] = useState("");
  const [upcomingFailureDetail, setUpcomingFailureDetail] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  /** Cita archivada abierta: no viene en las listas del calendario. */
  const [archived, setArchived] = useState<BookingDto | null>(null);
  const [version, setVersion] = useState(0);
  const [openDay, setOpenDay] = useState<string | null>(null);
  const [preset, setPreset] = useState<AgendaPreset>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Día elegido en el calendario pequeño del teléfono. */
  const [pickedDay, setPickedDay] = useState<string | null>(null);
  useTapAway(activityFilter !== "all", () => setActivityFilter("all"));
  // true solo cuando el operador movió el rango a mano: es lo que impide que el
  // `today` del servidor le devuelva la vista a agosto mientras mira octubre.
  const touched = useRef(false);
  const formAnchor = useRef<HTMLDivElement>(null);

  // Depende del tramo y no del día: moverse dentro del mismo mes no vuelve a pedir todo.
  const { from, to } = rangeForView(anchor, view);
  const refresh = useCallback(async () => {
    const query = `from=${from}&to=${to}${activityFilter === "all" ? "" : `&activityType=${activityFilter}`}`;
    const [listRes, availRes, upcomingRes, tasksRes] = await Promise.all([
      fetch(`/api/bookings?${query}`).catch(() => null),
      fetch(`/api/calendar/availability?${query}`).catch(() => null),
      fetch("/api/bookings?upcoming=1").catch(() => null),
      fetch(`/api/calendar/tasks?${query}`).catch(() => null),
    ]);

    if (listRes?.ok) {
      const data = (await listRes.json().catch(() => null)) as {
        bookings?: BookingDto[];
        timezone?: string;
        weeklyHours?: AgendaWeeklyHours;
        today?: string;
        maxDaysAhead?: number;
      } | null;
      setBookings(data?.bookings ?? []);
      setListFailed(false);
      if (data?.timezone) setTimezone(data.timezone);
      if (data?.weeklyHours) setWeeklyHours(data.weeklyHours);
      if (typeof data?.maxDaysAhead === "number") setMaxDaysAhead(data.maxDaysAhead);
      if (data?.today) {
        setToday(data.today);
        if (!touched.current) setAnchor(data.today);
      }
    } else {
      // Un 500 no es «no hay citas»: se dice, y la rejilla no se llena de vacíos.
      setBookings([]);
      setListFailed(true);
      setListFailureDetail(await readFailure(listRes, "/api/bookings"));
    }

    if (upcomingRes?.ok) {
      const data = (await upcomingRes.json().catch(() => null)) as { bookings?: BookingDto[] } | null;
      setUpcomingBookings(data?.bookings ?? []);
      setUpcomingFailed(false);
    } else {
      setUpcomingBookings([]);
      setUpcomingFailed(true);
      setUpcomingFailureDetail(await readFailure(upcomingRes, "/api/bookings?upcoming=1"));
    }

    if (availRes?.ok) {
      const data = (await availRes.json().catch(() => null)) as {
        slots?: SlotDto[];
      } | null;
      setSlots(data?.slots ?? []);
      setAvailFailed(false);
    } else {
      setSlots([]);
      setAvailFailed(true);
      setAvailFailureDetail(await readFailure(availRes, "/api/calendar/availability"));
    }

    if (tasksRes?.ok) {
      const data = (await tasksRes.json().catch(() => null)) as { tasks?: CalendarTask[] } | null;
      setCalendarTasks(data?.tasks ?? []);
    } else {
      setCalendarTasks([]);
    }
    setVersion((current) => current + 1);
  }, [from, to, activityFilter, setBookings, setUpcomingBookings, setCalendarTasks]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // El alta vive arriba de la rejilla: al elegir un día más abajo, sobre todo en
  // el teléfono, se abriría fuera de la vista.
  useEffect(() => {
    if (preset) formAnchor.current?.scrollIntoView({ block: "start" });
  }, [preset]);

  // La agenda también la mueve la IA: SSE mantiene la vista viva.
  useEvents({ onBookingUpdated: () => void refresh() });
  useEffect(() => {
    const saved = () => void refresh();
    window.addEventListener(FOLLOW_UP_SAVED, saved);
    return () => window.removeEventListener(FOLLOW_UP_SAVED, saved);
  }, [refresh]);

  const selected = bookings?.find((b) => b.id === selectedId)
    ?? upcomingBookings?.find((b) => b.id === selectedId)
    ?? (archived?.id === selectedId ? archived : null);

  const matchesQuery = (booking: BookingDto) => matchesAllTerms(query, {
    text: [
      booking.title,
      booking.contact?.name,
      booking.assigneeName,
      booking.location,
      STATUS_LABEL[booking.status],
      booking.status,
      booking.dayIso,
      booking.time,
      booking.scheduledAtUtc,
      booking.notes,
    ],
  });
  const visibleBookings = (bookings ?? []).filter(matchesQuery);
  const foundCount = visibleBookings.length;
  useEffect(() => onFound(foundCount), [onFound, foundCount]);
  useEffect(() => onFilter(activityFilter !== "all"), [onFilter, activityFilter]);
  const visibleUpcomingBookings = (upcomingBookings ?? []).filter((booking) => matchesAllTerms(query, {
    text: [booking.title, booking.contact?.name, booking.assigneeName, booking.location, STATUS_LABEL[booking.status], booking.status, booking.dayIso, booking.time, booking.scheduledAtUtc, booking.notes],
  }));

  const taskBlocks: GridBlock[] = calendarTasks
    .filter((task) => activityFilter === "all" || (task.activityType ?? "tarea") === activityFilter)
    .map((task) => ({
    id: `task:${task.id}`,
    dayIso: task.dayIso,
    startMinutes: task.startMinutes,
    endMinutes: task.endMinutes,
    label: task.title,
    sub: task.projectName ?? task.assigneeName ?? undefined,
    meta: [
      task.dueDate ? `Vence ${dateLabel(task.dueDate)}` : "Sin vencimiento",
      task.assigneeName ?? "Sin responsable",
      task.priority ? `Prioridad ${task.priority}` : "Sin prioridad",
    ].join(" · "),
    activityType: task.activityType ?? "tarea",
    tone: task.estado === "terminado" ? "realizada" : "agendada",
  }));

  const bookingBlocks: GridBlock[] = visibleBookings.map((b) => ({
    id: b.id,
    dayIso: b.dayIso,
    startMinutes: b.startMinutes,
    endMinutes: b.endMinutes,
    label: b.title ?? activityTypeLabel(b.activityType),
    sub: b.contact && b.title ? b.contact.name : undefined,
    activityType: b.activityType,
    tone: toneFor(b),
  }));
  // Por hora: así las tres que caben en la casilla son las primeras del día.
  const gridBlocks: GridBlock[] = [...bookingBlocks, ...taskBlocks].sort((a, b) => a.startMinutes - b.startMinutes);

  const toItem = (block: GridBlock): DayListItem => {
      const booking = visibleBookings.find((item) => item.id === block.id);
      if (!booking) {
        const task = calendarTasks.find((item) => `task:${item.id}` === block.id);
        return { ...block, canOpen: Boolean(task?.projectId), canDelete: false };
      }
      return {
        ...block,
        sub: (booking.title && booking.contact?.name) || undefined,
        // Un bloqueo de horario sin notas no necesita decirlo.
        notes: booking.notes?.trim() || (booking.kind === "block" ? undefined : null),
        statusLabel: STATUS_LABEL[booking.status],
        canOpen: true,
        canDelete: true,
      };
  };
  const dayItems = gridBlocks.filter((block) => block.dayIso === openDay).map(toItem);
  // En la lista del teléfono van solo las citas; las tareas, si se piden en «Opciones».
  const listItems = (activityFilter === "all" ? gridBlocks.filter((block) => !block.id.startsWith("task:")) : gridBlocks).map(toItem);

  // El día elegido; si se cambió de mes, hoy o el primero que tenga algo.
  const month = anchor.slice(0, 7);
  const phoneDay = pickedDay?.startsWith(month) ? pickedDay
    : today.startsWith(month) ? today
      : listItems[0]?.dayIso ?? monthStartISO(anchor);
  const pickedItems = listItems.filter((item) => item.dayIso === phoneDay);
  const searching = query.trim() !== "";

  const gridFree: GridFreeSlot[] = slots.map((s) => ({
    id: s.startUtc,
    dayIso: s.dayIso,
    startMinutes: s.startMinutes,
    endMinutes: s.endMinutes,
  }));

  /** Un `PATCH` sobre la cita seleccionada. Devuelve si hay que refrescar. */
  async function act(body: Record<string, unknown>): Promise<boolean> {
    if (!selected) return false;
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/bookings/${selected.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    setBusy(false);
    const data = res ? ((await res.json().catch(() => null)) as ErrorResponse | null) : null;
    if (!res?.ok) {
      setError(data?.error?.message ?? "No se pudo completar la acción.");
      return false;
    }
    // Con resultado sale del calendario y queda en Archivadas.
    if (body.action === "cancel" || body.action === "status") setSelectedId(null);
    await refresh();
    return true;
  }

  async function deleteBookingById(id: string): Promise<boolean> {
    setBusy(true);
    setError(null);
    const response = await fetch(`/api/bookings/${id}`, { method: "DELETE" }).catch(() => null);
    setBusy(false);
    if (!response?.ok) {
      setError(await readFailure(response, "/api/bookings/[id] DELETE"));
      return false;
    }
    setSelectedId(null);
    await refresh();
    return true;
  }

  function selectBlock(id: string) {
    if (id.startsWith("task:")) {
      const task = calendarTasks.find((item) => `task:${item.id}` === id);
      if (task?.projectId) window.location.href = `/projects?projectId=${encodeURIComponent(task.projectId)}`;
      return;
    }
    setSelectedId(id);
    setFormOpen(false);
    setError(null);
  }

  /** Alta. El 201 es contrato; cualquier otro código se muestra tal cual. */
  async function create(draft: NewBookingDraft) {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/bookings", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(draft),
    }).catch(() => null);
    setBusy(false);

    if (res?.status !== 201) {
      const data = res
        ? ((await res.json().catch(() => null)) as ErrorResponse | null)
        : null;
      setError(
        data?.error?.message ??
          "No se pudo crear. Si la hora está fuera de tu horario o el instante ya está ocupado, el servidor lo dice arriba."
      );
      // `slot_taken` viene con alternativas frescas: se pintan de inmediato en
      // vez de obligar a volver a consultar la disponibilidad.
      if (data?.slots?.length) setSlots(data.slots);
      return;
    }

    const data = (await res.json().catch(() => null)) as {
      booking?: { id?: string };
      bookingId?: string;
    } | null;
    const created = data?.booking?.id ?? data?.bookingId ?? null;
    setPreset(null);
    setFormOpen(false);
    setSelectedId(created);
    await refresh();
  }

  function pick(dayIso: string, startMinutes: number | null) {
    setOpenDay(null);
    setPreset({ dayIso, startMinutes });
    setFormOpen(true);
    setSelectedId(null);
    setError(null);
  }

  const activityFilters = (
    <div className="flex flex-wrap items-center gap-1.5" aria-label="Filtrar por tipo de actividad">
      {CALENDAR_FILTER_TYPES.map((item) => (
        <button key={item.id} type="button" onClick={() => setActivityFilter((current) => current === item.id ? "all" : item.id)} aria-pressed={activityFilter === item.id} className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${activityFilter === item.id ? "border-brand bg-brand-tint text-brand-text" : "border-border-strong text-text-2 hover:bg-accent"}`} title={`Filtrar ${item.label}`}>
          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: item.color }} aria-hidden />{item.label}
        </button>
      ))}
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      <div className={`flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between ${phone && !formOpen ? "hidden" : ""}`}>
        {!phone && <div className="flex flex-wrap items-center gap-1">
          <Button
            size="icon"
            variant="outline"
            aria-label="Periodo anterior"
            onClick={() => {
              touched.current = true;
              setAnchor((a) => shiftISO(a, view, -1));
            }}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              touched.current = false;
              setAnchor(today || anchor);
            }}
          >
            Hoy
          </Button>
          <Button
            size="icon"
            variant="outline"
            aria-label="Periodo siguiente"
            onClick={() => {
              touched.current = true;
              setAnchor((a) => shiftISO(a, view, 1));
            }}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
          <span className="ml-1 text-sm font-bold text-foreground first-letter:uppercase sm:ml-2">
            {rangeLabel(anchor, view)}
          </span>
        </div>}

        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Vista">
          {!phone && VIEWS.map((v) => (
            <Button
              key={v.id}
              size="sm"
              variant={view === v.id ? "default" : "outline"}
              onClick={() => setView(v.id)}
            >
              {v.label}
            </Button>
          ))}
          {formOpen
            ? <Button size="sm" variant="outline" onClick={() => setFormOpen(false)}>Cerrar formulario</Button>
            : !phone && <AddButton onClick={() => setFormOpen(true)}>Agregar cita</AddButton>}
        </div>
      </div>

      <div data-phone-extra>{activityFilters}</div>
      {activityFilter !== "all" && (
        <p className="flex items-center justify-between gap-3 rounded-lg bg-subtle px-3 text-xs text-text-2 md:hidden">
          Solo {CALENDAR_FILTER_TYPES.find((item) => item.id === activityFilter)?.label ?? activityTypeLabel(activityFilter)}
          <button type="button" className="min-h-10 font-semibold underline" onClick={() => setActivityFilter("all")}>Ver todo</button>
        </p>
      )}

      <p data-phone-extra className="text-xs text-text-3">
        {slots.length > 0
          ? `${slots.length} ${slots.length === 1 ? "horario libre" : "horarios libres"} para citas`
          : availFailed
            ? "No se pudo leer la disponibilidad"
            : "Sin horarios libres para citas"}{" "}
        · hora de {timezone.split("/").pop()!.replace(/_/g, " ")}
      </p>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      {formOpen && (
        <div ref={formAnchor} className="scroll-mt-4">
          <AgendaForm
            timezone={timezone}
            weeklyHours={weeklyHours}
            maxDate={today ? addDaysISO(today, maxDaysAhead) : undefined}
            preset={preset}
            slots={slots}
            busy={busy}
            error={error}
            onCancel={() => {
              setFormOpen(false);
              setPreset(null);
              setError(null);
            }}
            onSubmit={create}
          />
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-4">
          {!bookings && <Loading rows={5} label="Cargando calendario…" />}
          {listFailed && bookings?.length === 0 ? (
            <LoadError
              message="No se pudo leer la agenda."
              detail={`${listFailureDetail} El detalle completo queda en Ajustes → Diagnóstico.`}
              onRetry={() => void refresh()}
            />
          ) : (
            bookings && (phone ? (searching ? (
              listItems.length > 0
                ? <AgendaList items={listItems} today={today || anchor} onOpen={selectBlock} />
                : <p className="text-sm text-text-2">Nada coincide con «{query.trim()}» en {rangeLabel(anchor, view)}.</p>
            ) : (
              <>
                <MonthMini
                  anchor={anchor}
                  today={today}
                  selected={phoneDay}
                  items={listItems}
                  onSelect={setPickedDay}
                  onMove={(delta) => { touched.current = true; setPickedDay(null); setAnchor((day) => shiftISO(day, "month", delta)); }}
                  onToday={() => { touched.current = false; setPickedDay(null); setAnchor(today || anchor); }}
                />
                <section aria-label={dayLabelFullISO(phoneDay)} className="space-y-2">
                  {pickedItems.length > 0 ? <AgendaList items={pickedItems} today={today || anchor} onOpen={selectBlock} />
                    : <h3 className="text-base font-bold first-letter:uppercase">{phoneDay === today ? "Hoy, " : ""}{dayLabelFullISO(phoneDay)}</h3>}
                  <div className="flex items-center justify-between gap-3 rounded-[16px] border bg-card px-3.5 py-2.5 text-[15px] text-text-2">
                    {pickedItems.length > 0 ? "¿Otra cita este día?" : "Sin citas"}
                    <button type="button" className="min-h-11 text-sm font-semibold text-foreground underline underline-offset-4" onClick={() => pick(phoneDay, null)}>Agendar aquí</button>
                  </div>
                </section>
                {listItems.some((item) => item.dayIso > phoneDay) && (
                  <div className="border-t pt-4"><AgendaList items={listItems.filter((item) => item.dayIso > phoneDay)} today={today || anchor} onOpen={selectBlock} /></div>
                )}
              </>
            )) : (
              <CalendarGrid
                view={view}
                anchor={anchor}
                today={today || anchor}
                blocks={gridBlocks}
                free={gridFree}
                selectedId={selectedId}
                onSelect={selectBlock}
                onPick={pick}
                onOpenDay={(dayIso) => {
                  setOpenDay(dayIso);
                  setError(null);
                }}
              />
            ))
          )}

          {bookings && bookings.length === 0 && !listFailed && !searching && (
            <p className="text-sm text-text-3">
              {phone ? "No hay citas este mes. Toca un día para agendar ahí, o" : "Este rango está vacío. Toca un día para agendar ahí, o"}{" "}
              configura tu horario en Ajustes → Calendario para que la IA empiece
              a cerrar huecos sola.
            </p>
          )}

          {bookings && !listFailed && (
            <ArchivedBookings
              version={version}
              matches={(booking) => matchesQuery(booking) && (activityFilter === "all" || booking.activityType === activityFilter)}
              onOpen={(booking) => { setArchived(booking); setSelectedId(booking.id); setFormOpen(false); setError(null); }}
            />
          )}

        </div>

        <div className="space-y-4">
          {!phone && <UpcomingBookings
            bookings={visibleUpcomingBookings}
            loading={upcomingBookings === null && !upcomingFailed}
            failed={upcomingFailed}
            failureDetail={upcomingFailureDetail}
            timezone={timezone}
            onRetry={() => void refresh()}
            onSelect={(booking) => {
              setSelectedId(booking.id);
              setFormOpen(false);
              setError(null);
            }}
          />}
          {availFailed && (
            <LoadError
              message="No se pudo leer la disponibilidad."
              detail={`${availFailureDetail} El detalle completo queda en Ajustes → Diagnóstico.`}
              onRetry={() => void refresh()}
            />
          )}
        </div>
      </div>

      {/* Abrir una cita tapa la lista; al cerrarla se vuelve al mismo día. */}
      {openDay && !selected && (
        <DayList
          dayIso={openDay}
          items={dayItems}
          filtered={activityFilter !== "all" || query.trim() !== ""}
          busy={busy}
          error={error}
          onOpen={selectBlock}
          onDelete={deleteBookingById}
          onAdd={() => pick(openDay, null)}
          onClose={() => {
            setOpenDay(null);
            setError(null);
          }}
        />
      )}

      {selected && (
        <div
          className="sheet-overlay fixed inset-0 z-[70] flex items-end justify-center bg-overlay p-3 sm:items-center sm:p-5"
          onClick={(event) => {
            if (event.target === event.currentTarget) setSelectedId(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Detalle de ${selected.title ?? "cita"}`}
            className="sheet sheet-flush my-auto max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-xl border border-border bg-card shadow-pop"
          >
            <BookingDetail
              key={selected.id}
              booking={selected}
              timezone={timezone}
              slots={slots}
              busy={busy}
              error={error}
              onAct={act}
              onDelete={() => deleteBookingById(selected.id)}
              onClose={() => setSelectedId(null)}
            />
          </div>
        </div>
      )}
    </div>
  );
}

function dateLabel(value: string): string {
  return new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", year: "numeric" }).format(new Date(value));
}

function UpcomingBookings({
  bookings,
  loading,
  failed,
  failureDetail,
  timezone,
  onRetry,
  onSelect,
}: {
  bookings: BookingDto[];
  loading: boolean;
  failed: boolean;
  failureDetail: string;
  timezone: string;
  onRetry: () => void;
  onSelect: (booking: BookingDto) => void;
}) {
  return (
    <aside className="flex max-h-[calc(100dvh-12rem)] min-h-[28rem] flex-col rounded-xl border bg-card p-4 sm:p-5" aria-label="Próximas citas">
      <header className="mb-3">
        <h2 className="text-lg font-semibold">Próximas citas</h2>
        <p className="mt-1 text-sm text-muted-foreground">Ordenadas de la más cercana a la más lejana</p>
      </header>
      {failed ? (
        <LoadError
          message="No se pudieron cargar las próximas citas."
          detail={`${failureDetail} El detalle completo queda en Ajustes → Diagnóstico.`}
          onRetry={onRetry}
        />
      ) : loading ? (
        <p className="py-4 text-sm text-muted-foreground">Cargando próximas citas…</p>
      ) : bookings.length === 0 ? (
        <p className="py-4 text-sm text-muted-foreground">No hay citas próximas registradas.</p>
      ) : (
        <ol className="min-h-0 flex-1 divide-y overflow-y-auto">
          {bookings.map((booking) => {
            const date = new Intl.DateTimeFormat("es-MX", {
              day: "numeric",
              month: "short",
              timeZone: timezone,
            }).format(new Date(booking.scheduledAtUtc));
            const details = [booking.contact?.name, booking.assigneeName].filter(Boolean).join(" · ");
            const statusColor = booking.status === "agendada"
              ? "bg-warning-tint text-warning-text"
              : booking.status === "realizada"
                ? "bg-success-tint text-success-text"
                : booking.status === "no_show"
                  ? "bg-danger-tint text-danger-text"
                  : "bg-subtle text-text-3";
            return (
              <li key={booking.id}>
                <button
                  type="button"
                  onClick={() => onSelect(booking)}
                  className={`group flex w-full flex-col items-start gap-2 border-l-[3px] py-4 pl-3 text-left transition-colors ${booking.status === "agendada" ? "border-l-warning-soft hover:bg-warning-tint/40" : "border-l-info-soft hover:bg-info-tint/40"}`}
                >
                  <span className={`rounded-full px-2 py-1 text-xs font-semibold tabular-nums ${booking.status === "agendada" ? "bg-warning-tint text-warning-text" : "bg-info-tint text-info"}`}>{date} · {booking.time}</span>
                  <span className={`text-sm font-semibold text-foreground ${booking.status === "agendada" ? "group-hover:text-warning-text" : "group-hover:text-info"}`}>{booking.title ?? booking.contact?.name ?? "Cita"}</span>
                  {details && <span className="text-sm text-text-2">{details}</span>}
                  <Badge className={statusColor}>{STATUS_LABEL[booking.status]}</Badge>
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </aside>
  );
}
