"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ContactPicker } from "@/components/contact-picker";
import { partyFields } from "@/lib/party";
import { MemberPicker } from "@/components/member-picker";
import { zonedInputToUtc } from "@/lib/caltodo";
import { zonedDateInput } from "@/lib/dates";
import { addDaysISO, isValidTimeZone, weekdayKeyOf, type Interval, type WeekdayKey } from "@/lib/time/slots";
import {
  durationFromRange,
  endHHMM,
  hhmm,
  minutesOfHHMM,
} from "@/lib/agenda/view-model";
import type { ActivityTypeId, SlotDto } from "@/lib/agenda/dto";
import {
  ACTIVITY_TYPES,
  activityNeedsContact,
} from "@/lib/agenda/activity-types";

/**
 * Alta de una cita (o de un bloqueo) desde la vista de calendario.
 *
 * NO habla con la API: quien recibe el borrador ya hecho es el contenedor, que
 * es el que refresca lista y disponibilidad después de cada operación. Así el
 * formulario puede reabrirse con lo que el servidor rechazo sin duplicar el
 * camino de fetch ni esconder el error.
 *
 * La fecha y la hora se interpretan SIEMPRE en la zona del negocio
 * (`zonedInputToUtc`), no en la del navegador: un `<input type="time">` escribe
 * hora de pared sin zona, y leerla como local corrida seis horas.
 */

export type NewBookingDraft = {
  kind: "session" | "block";
  activityType: ActivityTypeId;
  contactId: string | null;
  supplierId?: string | null;
  startUtc: string;
  durationMinutes: number;
  title: string | null;
  location: string | null;
  notes: string | null;
  assignedUserId?: string | null;
};

/**
 * Lo que la rejilla sabe cuando se abre el formulario.
 *
 * `startMinutes` en `null` es «día elegido, hora no»: un clic en el número del
 * mes no es un clic en las 00:00, y sembrar medianoche produciría un rechazo
 * seguro del horario. Se deja la hora vacía y los chips de huecos la proponen.
 */
export type AgendaPreset = { dayIso: string; startMinutes: number | null } | null;

export type AgendaWeeklyHours = Partial<Record<WeekdayKey, Interval[]>>;

/** Rango continuo desde la primera apertura hasta el último cierre del día. */
export function fullWorkingDayRange(
  day: string,
  timezone: string,
  weeklyHours: AgendaWeeklyHours
): Interval | null {
  const weekday = weekdayKeyOf(day, timezone);
  const intervals = weekday ? weeklyHours[weekday] ?? [] : [];
  const valid = intervals.filter((interval) => minutesOfHHMM(interval.start) !== null && minutesOfHHMM(interval.end) !== null && interval.start < interval.end);
  if (valid.length === 0) return null;
  return {
    start: valid.reduce((earliest, current) => current.start < earliest ? current.start : earliest, valid[0]!.start),
    end: valid.reduce((latest, current) => current.end > latest ? current.end : latest, valid[0]!.end),
  };
}

/**
 * Lo que el formulario manda, decidido en UNA función pura.
 *
 * vive fuera del componente porque es la única barrera entre «hora de pared que
 * alguien tecleó» y el instante que se guarda: interpretarla con la zona del
 * navegador en vez de la del calendario corre la cita seis horas, y eso pasó de
 * verdad en el fork. Al ser pura se puede jurar en `cita-alta-manual.test.ts`
 * sin navegador y sin reloj.
 */
export type DraftInput = {
  kind: "session" | "block";
  activityType?: ActivityTypeId;
  contactId: string | null;
  day: string;
  start: string;
  durationMinutes: number;
  title: string;
  location: string;
  notes: string;
  timezone: string;
  assignedUserId?: string | null;
  maxDate?: string;
};

export function buildDraft(
  input: DraftInput
): { ok: true; draft: NewBookingDraft } | { ok: false; error: string } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.day))
    return { ok: false, error: "Falta la fecha." };
  if (input.maxDate && input.day > input.maxDate) {
    return { ok: false, error: `Solo se pueden agendar citas hasta ${input.maxDate}.` };
  }
  if (minutesOfHHMM(input.start) === null)
    return { ok: false, error: "Falta una hora de inicio válida (HH:MM)." };
  const maxDuration = input.kind === "block" ? 1440 : 600;
  if (input.durationMinutes < 5 || input.durationMinutes > maxDuration)
    return {
      ok: false,
      error: `La duración debe estar entre 5 y ${maxDuration} minutos.`,
    };
  if (!isValidTimeZone(input.timezone))
    return {
      ok: false,
      error: "La zona del calendario no es válida: corrígela en Ajustes → Agenda.",
    };
  const when = zonedInputToUtc(`${input.day}T${input.start}`, input.timezone);
  if (!when) return { ok: false, error: "Esa fecha y hora no se pueden interpretar." };
  const text = (value: string): string | null => value.trim() || null;
  const activityType = input.activityType ?? "cita";
  return {
    ok: true,
    draft: {
      kind: input.kind,
      activityType,
      // Cualquier actividad puede llevar contacto o proveedor; el bloqueo nunca.
      ...partyFields(input.kind === "session" ? input.contactId : null),
      startUtc: when.toISOString(),
      durationMinutes: input.durationMinutes,
      title: input.kind === "session" ? text(input.title) : null,
      location: text(input.location),
      notes: text(input.notes),
      ...(input.assignedUserId !== undefined ? { assignedUserId: input.assignedUserId } : {}),
    },
  };
}

const MODALITIES = ["Presencial", "Videollamada", "Teléfono", "En oficina"];
const DURATIONS = [
  { minutes: 15, label: "15 min" },
  { minutes: 30, label: "30 min" },
  { minutes: 60, label: "1 h" },
  { minutes: 90, label: "1 h 30" },
  { minutes: 120, label: "2 h" },
];
const SLOTS_SHOWN = 8;

export function AgendaForm({
  timezone,
  weeklyHours,
  maxDate,
  preset,
  slots,
  busy,
  error,
  onCancel,
  onSubmit,
}: {
  timezone: string;
  weeklyHours: AgendaWeeklyHours;
  /** Última fecha reservable según la ventana configurada en Ajustes → Agenda. */
  maxDate?: string;
  preset: AgendaPreset;
  slots: SlotDto[];
  busy: boolean;
  error: string | null;
  onCancel: () => void;
  onSubmit: (draft: NewBookingDraft) => Promise<void>;
}) {
  const [kind, setKind] = useState<"session" | "block">("session");
  const [activityType, setActivityType] = useState<ActivityTypeId>("cita");
  const [contactId, setContactId] = useState<string | null>(null);
  const [assignedUserId, setAssignedUserId] = useState<string | null>(null);
  const [day, setDay] = useState(preset?.dayIso ?? zonedDateInput(new Date(), timezone));
  const [start, setStart] = useState(
    preset?.startMinutes != null ? hhmm(preset.startMinutes) : ""
  );
  const [endMode, setEndMode] = useState<"duration" | "end">("duration");
  const [duration, setDuration] = useState(30);
  const [customDuration, setCustomDuration] = useState(false);
  const [allSlots, setAllSlots] = useState(false);
  const [end, setEnd] = useState("");
  const [title, setTitle] = useState("");
  const [location, setLocation] = useState("");
  const [notes, setNotes] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);

  // Un clic en un hueco de la rejilla llena la fecha y la hora. Se depende de
  // los valores primitivos, no del objeto: el contenedor lo reconstruye en cada
  // render y un efecto por identidad nueva se dispararía en cada tecla.
  const presetDay = preset?.dayIso;
  const presetMinutes = preset?.startMinutes;
  useEffect(() => {
    if (!presetDay) return;
    setDay(presetDay);
    setStart(presetMinutes != null ? hhmm(presetMinutes) : "");
    setLocalError(null);
  }, [presetDay, presetMinutes]);

  // En modo «hasta», el fin se deriva de la duración al cambiarla; en modo
  // «duración», el fin escrito deja de interesar. Un solo campo manda.
  useEffect(() => {
    if (endMode !== "duration") return;
    if (!start) return;
    setEnd(endHHMM(start, duration));
  }, [endMode, start, duration]);

  const effectiveDuration =
    endMode === "duration"
      ? duration
      : durationFromRange(start, end) ?? duration;
  // Los huecos que llegan son de quien mira la agenda. Si atiende otra persona se
  // piden los suyos: sus citas son las que estorban, no las de quien captura.
  const [assigneeSlots, setAssigneeSlots] = useState<SlotDto[] | null>(null);
  useEffect(() => {
    setAssigneeSlots(null);
    if (!assignedUserId || !day) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ from: day, to: day, assignedUserId });
    fetch(`/api/calendar/availability?${query}`, { signal: controller.signal })
      .then((res) => (res.ok ? (res.json() as Promise<{ slots?: SlotDto[] }>) : null))
      .then((data) => data?.slots && setAssigneeSlots(data.slots))
      .catch(() => {});
    return () => controller.abort();
  }, [assignedUserId, day]);
  const daySlots = (assigneeSlots ?? slots).filter((s) => s.dayIso === day);
  const workingDay = fullWorkingDayRange(day, timezone, weeklyHours);

  const cancel = useRef(onCancel);
  useEffect(() => { cancel.current = onCancel; });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && !event.defaultPrevented) cancel.current(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  async function submit() {
    setLocalError(null);
    const built = buildDraft({
      kind,
      activityType,
      contactId,
      assignedUserId,
      maxDate,
      day,
      start,
      durationMinutes: effectiveDuration,
      title,
      location,
      notes,
      timezone,
    });
    if (!built.ok) {
      setLocalError(built.error);
      return;
    }
    await onSubmit(built.draft);
  }

  const today = zonedDateInput(new Date(), timezone);
  const label = ACTIVITY_TYPES.find((item) => item.id === activityType)?.label ?? "Cita";
  const needsContact = activityNeedsContact(activityType);
  const startMinutes = minutesOfHHMM(start);
  const ready = startMinutes !== null && effectiveDuration >= 5;
  const shownSlots = allSlots ? daySlots : daySlots.slice(0, SLOTS_SHOWN);
  const takenTime = kind === "session" && start !== "" && daySlots.length > 0 && !daySlots.some((slot) => slot.time === start);
  const presetDuration = endMode === "duration" && !customDuration && DURATIONS.some((item) => item.minutes === duration);
  const extras = [location.trim(), notes.trim() && "con notas"].filter(Boolean).join(" · ");

  return (
    <div className="sheet-overlay fixed inset-0 z-50 flex items-end justify-center bg-overlay p-4 sm:items-center">
    <div role="dialog" aria-modal="true" aria-labelledby="cita-form-title" data-agenda-form className="form-dialog-shell my-auto !max-w-2xl max-md:!max-w-none">
      <header className="form-dialog-header">
        <div className="min-w-0">
          <h3 id="cita-form-title" className="form-dialog-title">Agregar cita</h3>
          <p className="mt-1 text-sm text-text-2">Hora de {timezone.split("/").pop()!.replace(/_/g, " ")}.</p>
        </div>
        <button type="button" onClick={onCancel} disabled={busy} aria-label="Cerrar" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-text-2 hover:bg-bg-hover hover:text-text"><X className="h-5 w-5" aria-hidden /></button>
      </header>
      <div className="form-dialog-scroll">
      <section className="form-dialog-section space-y-6">

      <fieldset data-choice-field data-choice-next>
        <legend className="form-dialog-label mb-2">¿Qué quieres agendar?</legend>
        <div className="flex flex-wrap gap-2">
          {ACTIVITY_TYPES.map((item) => (
            <Choice key={item.id} selected={activityType === item.id} onClick={() => {
              setActivityType(item.id);
              setKind(item.id === "bloqueo" ? "block" : "session");
            }}>
              <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: item.color }} />
              {item.label}
            </Choice>
          ))}
        </div>
      </fieldset>

      {kind === "session" && (
        <ContactPicker label={needsContact ? "Contacto asociado" : "Contacto (opcional)"} value={contactId} onChange={(id, contact) => {
          setContactId(id);
          setAssignedUserId(contact?.assignedUserId ?? null);
        }} />
      )}

      <div data-choice-field data-choice-next className="space-y-2">
        <Label htmlFor="cita-day">¿Qué día?</Label>
        <div className="flex flex-wrap items-center gap-2">
          <Choice selected={day === today} onClick={() => setDay(today)}>Hoy</Choice>
          <Choice selected={day === addDaysISO(today, 1)} onClick={() => setDay(addDaysISO(today, 1))}>Mañana</Choice>
          <Input id="cita-day" type="date" max={maxDate} value={day} onChange={(e) => setDay(e.target.value)} className="h-11 w-44" />
        </div>
      </div>

      <div data-choice-field data-choice-next className="space-y-2">
        <Label htmlFor="cita-start">¿A qué hora empieza?</Label>
        {kind === "block" && workingDay && (
          <Choice
            selected={endMode === "end" && start === workingDay.start && end === workingDay.end}
            onClick={() => {
              setStart(workingDay.start);
              setEndMode("end");
              setEnd(workingDay.end);
              setLocalError(null);
            }}
          >
            Todo el día hábil · {workingDay.start}–{workingDay.end}
          </Choice>
        )}
        {kind === "session" && daySlots.length > 0 && (
          <div role="group" aria-label="Huecos libres este día" className="grid grid-cols-4 gap-2 sm:grid-cols-6">
            {shownSlots.map((slot) => (
              <Choice key={slot.startUtc} selected={start === slot.time} onClick={() => setStart(slot.time)}>{slot.time}</Choice>
            ))}
          </div>
        )}
        {kind === "session" && daySlots.length > SLOTS_SHOWN && (
          <button type="button" className="min-h-10 text-sm font-medium underline underline-offset-2" onClick={() => setAllSlots(!allSlots)}>
            {allSlots ? "Ver menos horarios" : `Ver los ${daySlots.length} horarios libres`}
          </button>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {kind === "session" && daySlots.length > 0 && <span className="text-sm text-text-3">Otra hora</span>}
          <Input id="cita-start" type="time" step={300} value={start} onChange={(e) => setStart(e.target.value)} className="h-11 w-40 pr-10" />
        </div>
        {takenTime && <p className="text-xs text-text-3">Esa hora no está entre los horarios libres. Si no se puede usar, te avisaremos al guardar.</p>}
      </div>

      <div data-choice-field data-choice-next className="space-y-2">
        <span data-question id="cita-duracion" className="form-dialog-label">¿Cuánto dura?</span>
        <div role="group" aria-labelledby="cita-duracion" className="flex flex-wrap gap-2">
          {DURATIONS.map((item) => (
            <Choice key={item.minutes} selected={presetDuration && duration === item.minutes} onClick={() => { setEndMode("duration"); setCustomDuration(false); setDuration(item.minutes); }}>{item.label}</Choice>
          ))}
          <Choice selected={endMode === "duration" && !presetDuration} onClick={() => { setEndMode("duration"); setCustomDuration(true); }}>Otra</Choice>
          <Choice selected={endMode === "end"} onClick={() => setEndMode("end")}>Hasta una hora</Choice>
        </div>
        {endMode === "duration" && !presetDuration && (
          <div className="flex items-center gap-2">
            <Label htmlFor="cita-duration">Minutos</Label>
            <Input id="cita-duration" type="number" inputMode="numeric" min={5} max={kind === "block" ? 1440 : 600} step={5} value={duration || ""} onChange={(e) => setDuration(Number(e.target.value) || 0)} className="h-11 w-24" />
          </div>
        )}
        {endMode === "end" && (
          <div className="flex items-center gap-2">
            <Label htmlFor="cita-end">Termina a las</Label>
            <Input id="cita-end" type="time" step={300} value={end} onChange={(e) => setEnd(e.target.value)} className="h-11 w-36" />
          </div>
        )}
      </div>

      {kind === "session" && (
        <div className="space-y-2">
          <Label htmlFor="cita-title">Título (opcional)</Label>
          <Input id="cita-title" value={title} maxLength={255} onChange={(e) => setTitle(e.target.value)} placeholder="Revisión de propuesta" className="h-11" />
        </div>
      )}

      <details className="group rounded-lg border">
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 truncate">{kind === "session" ? "Responsable, lugar y notas" : "Notas"}{extras && <span className="font-normal text-text-3"> · {extras}</span>}</span>
          <ChevronDown aria-hidden className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" />
        </summary>
        <div className="space-y-4 border-t p-3">
          {kind === "session" && (
            <>
              <MemberPicker
                value={assignedUserId}
                onChange={setAssignedUserId}
                label={needsContact ? "Responsable de la cita" : "Responsable de la actividad"}
                emptyLabel={needsContact ? "Quien atiende al cliente" : "Sin responsable"}
              />
              <div className="space-y-2">
                <Label htmlFor="cita-location">Lugar o modalidad</Label>
                <div className="flex flex-wrap gap-2">
                  {MODALITIES.map((item) => <Choice key={item} selected={location === item} onClick={() => setLocation(location === item ? "" : item)}>{item}</Choice>)}
                </div>
                <Input id="cita-location" value={location} maxLength={255} onChange={(e) => setLocation(e.target.value)} placeholder="O escribe la dirección" className="h-11" />
              </div>
            </>
          )}
          <div className="space-y-2">
            <Label htmlFor="cita-notes">Notas</Label>
            <textarea id="cita-notes" value={notes} rows={3} onChange={(e) => setNotes(e.target.value)} placeholder="Qué se va a atender, qué hay que llevar…" className="w-full rounded-md border bg-card p-3 text-sm" />
          </div>
        </div>
      </details>

      </section>
      </div>
      <div className="form-dialog-footer flex-wrap items-center">
        <p aria-live="polite" className="w-full text-sm font-medium sm:w-auto sm:flex-1">
          {!day ? "Elige el día." : !ready ? "Elige la hora para guardar." : `${label} · ${dayLabel(day)}, ${hhmm(startMinutes)}–${endHHMM(start, effectiveDuration)}`}
        </p>
        {(localError || error) && <p role="alert" className="w-full text-sm text-danger-text">{localError ?? error}</p>}
        <Button className="h-11" variant="outline" onClick={onCancel} disabled={busy}>Cancelar</Button>
        <Button className="h-11 sm:px-8" onClick={() => void submit()} disabled={busy}>
          {busy ? "Guardando…" : `Guardar ${label.toLowerCase()}`}
        </Button>
      </div>
    </div>
    </div>
  );
}

/** Opción que se toca una vez. `aria-pressed` la anuncia elegida sin depender del color. */
function Choice({ selected, onClick, children }: { selected: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${selected ? "border-primary bg-primary text-primary-foreground" : "border-border-strong bg-card text-foreground hover:border-foreground"}`}
    >
      {children}
    </button>
  );
}

/** «vie 8 ene»: el día es una fecha de calendario, sin zona. */
const dayLabel = (day: string) =>
  new Intl.DateTimeFormat("es-MX", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`)).replace(",", "");
