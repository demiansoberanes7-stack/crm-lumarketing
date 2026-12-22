import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, Clock, MapPin, Plus, User } from "lucide-react";
import type { Advisor, Lead, Property, RoleId, Visit, VisitStatus } from "@/types/crm";
import type { SlotDto } from "@/lib/agenda/dto";
import { scopeVisitsByRole } from "@/lib/crm/crmLogic";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/inmobiliaria/ui/StatusBadge";
import { Drawer, Modal, Tabs } from "@/components/inmobiliaria/ui/Primitives";

export interface AgendaViewProps {
  visits: Visit[];
  properties: Property[];
  leads: Lead[];
  advisors: Advisor[];
  activeRole: RoleId;
  activeAdvisorId: string;
  onUpdateVisitStatus: (visitId: string, status: VisitStatus, scheduledAtUtc?: string) => Promise<boolean>;
  onCreateVisit: (visit: Omit<Visit, "id">) => Promise<boolean>;
}

const STATUS_LABELS: Record<VisitStatus, string> = {
  Pendiente: "Pendiente",
  Aprobada: "Aprobada",
  Tentativa: "Tentativa",
  "En curso": "En curso",
  Retrasada: "Retrasada",
  Completada: "Completada",
  Cancelada: "Cancelada",
  Reprogramada: "Reprogramada",
  "No se presentó": "No se presentó",
  Rechazada: "Rechazada",
};

const TRANSITIONS: Record<VisitStatus, VisitStatus[]> = {
  Pendiente: ["Tentativa", "Aprobada", "Rechazada", "Cancelada"],
  Tentativa: ["Aprobada", "Pendiente", "Rechazada", "Cancelada"],
  Aprobada: ["En curso", "Completada", "Retrasada", "Cancelada"],
  "En curso": ["Completada"],
  Retrasada: ["Aprobada", "En curso", "Completada", "Cancelada"],
  Completada: [],
  Cancelada: [],
  Reprogramada: ["Pendiente", "Cancelada"],
  "No se presentó": [],
  Rechazada: [],
};

function isoDay(date: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function addDays(day: string, amount: number): string {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

function monthDays(day: string): string[] {
  const date = new Date(`${day.slice(0, 7)}-01T12:00:00Z`);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const first = new Date(Date.UTC(year, month, 1, 12));
  const count = new Date(Date.UTC(year, month + 1, 0, 12)).getUTCDate();
  const offset = first.getUTCDay();
  return [
    ...Array.from({ length: offset }, (_, index) => addDays(`${day.slice(0, 7)}-01`, index - offset)),
    ...Array.from({ length: count }, (_, index) => `${day.slice(0, 7)}-${String(index + 1).padStart(2, "0")}`),
  ];
}

function monthLabel(day: string): string {
  return new Intl.DateTimeFormat("es-MX", { month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(`${day.slice(0, 7)}-01T12:00:00Z`));
}

export const AgendaView: React.FC<AgendaViewProps> = ({
  visits,
  properties,
  leads,
  advisors,
  activeRole,
  activeAdvisorId,
  onUpdateVisitStatus,
  onCreateVisit,
}) => {
  const timezone = visits.find((visit) => visit.timezone)?.timezone ?? "America/Mexico_City";
  const today = isoDay(new Date(), timezone);
  const [viewTab, setViewTab] = useState<"mes" | "semana" | "dia" | "lista">("mes");
  const [selectedDate, setSelectedDate] = useState(today);
  const [statusFilter, setStatusFilter] = useState<"Todos" | VisitStatus>("Todos");
  const [selectedVisitId, setSelectedVisitId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedAdvisorId, setSelectedAdvisorId] = useState(activeAdvisorId);
  const [duration, setDuration] = useState(60);
  const [slots, setSlots] = useState<SlotDto[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [slotsError, setSlotsError] = useState<string | null>(null);
  const [savingStatus, setSavingStatus] = useState<VisitStatus | null>(null);
  const [rescheduleSlot, setRescheduleSlot] = useState("");

  const loadSlots = useCallback(async (signal?: AbortSignal) => {
    setSlotsLoading(true);
    setSlotsError(null);
    try {
      const advisorQuery = activeRole === "administrador" && selectedAdvisorId
        ? `&userId=${encodeURIComponent(selectedAdvisorId)}`
        : "";
      const response = await fetch(
        `/api/calendar/availability?from=${selectedDate}&to=${selectedDate}&durationMinutes=${duration}${advisorQuery}`,
        { signal }
      );
      const data = (await response.json().catch(() => null)) as { slots?: SlotDto[]; error?: { message?: string } } | null;
      if (!response.ok || !data?.slots) {
        setSlots([]);
        setSlotsError(data?.error?.message ?? "No se pudo consultar la disponibilidad.");
        return;
      }
      setSlots(data.slots);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setSlots([]);
      setSlotsError("Revisa tu conexión e inténtalo de nuevo.");
    } finally {
      if (!signal?.aborted) setSlotsLoading(false);
    }
  }, [selectedDate, duration, selectedAdvisorId, activeRole]);

  useEffect(() => {
    const controller = new AbortController();
    void loadSlots(controller.signal);
    return () => controller.abort();
  }, [loadSlots]);

  const scopedVisits = useMemo(() => {
    const base = scopeVisitsByRole(visits, activeRole, activeAdvisorId);
    return statusFilter === "Todos" ? base : base.filter((visit) => visit.status === statusFilter);
  }, [visits, activeRole, activeAdvisorId, statusFilter]);
  const selectedVisit = visits.find((visit) => visit.id === selectedVisitId) ?? null;
  const dayVisits = scopedVisits.filter((visit) => visit.date === selectedDate)
    .sort((a, b) => a.time.localeCompare(b.time));
  const days = monthDays(selectedDate);
  const weekStart = addDays(selectedDate, -new Date(`${selectedDate}T12:00:00Z`).getUTCDay());
  const weekDays = Array.from({ length: 7 }, (_, index) => addDays(weekStart, index));

  const selectDay = (day: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return;
    setSelectedDate(day);
  };

  const renderVisit = (visit: Visit, compact = false) => {
    const property = properties.find((item) => item.id === visit.propertyId);
    const lead = leads.find((item) => item.id === visit.leadId);
    return (
      <button
        key={visit.id}
        type="button"
        onClick={() => { setSelectedDate(visit.date); setSelectedVisitId(visit.id); setRescheduleSlot(""); }}
        className={cn(
          "group w-full rounded-xl border border-border bg-card text-left shadow-xs transition-[border-color,background-color,box-shadow] hover:border-brand-soft hover:bg-brand-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
          compact ? "p-2.5" : "p-3.5"
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-xs font-semibold tabular-nums text-brand-text">{visit.time}</span>
          <StatusBadge status={visit.status} />
        </div>
        <p className="mt-1.5 truncate text-xs font-semibold text-foreground">{property?.title ?? "Propiedad no disponible"}</p>
        <p className="mt-0.5 truncate text-[11px] text-text-3">{lead?.name ?? "Sin prospecto"} · {visit.durationMin} min</p>
      </button>
    );
  };

  return (
    <div className="space-y-5">
      <div className="ui-panel flex flex-col justify-between gap-3 p-3 sm:p-4 xl:flex-row xl:items-center">
        <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center">
          <div className="overflow-x-auto pb-1">
            <Tabs activeTab={viewTab} onChange={setViewTab} tabs={[
              { id: "mes", label: "Mensual" },
              { id: "semana", label: "Semanal" },
              { id: "dia", label: "Diaria" },
              { id: "lista", label: "Listado", count: scopedVisits.length },
            ]} />
          </div>
          <select aria-label="Filtrar por estado de visita" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as "Todos" | VisitStatus)} className="ui-control h-9 w-full sm:w-auto sm:min-w-48">
            <option value="Todos">Todos los estados ({visits.length})</option>
            {(Object.keys(STATUS_LABELS) as VisitStatus[]).map((status) => <option key={status} value={status}>{STATUS_LABELS[status]}</option>)}
          </select>
        </div>
        <Button type="button" size="sm" onClick={() => setCreateOpen(true)} className="w-full sm:w-auto xl:shrink-0">
          <Plus className="h-4 w-4" aria-hidden="true" /> Agendar visita
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <div className="min-w-0 xl:col-span-8">
          {viewTab === "mes" && (
            <div className="ui-panel overflow-hidden p-3 sm:p-4">
              <div className="mb-4 flex items-center justify-between gap-3">
                <Button type="button" size="icon" variant="ghost" aria-label="Mes anterior" onClick={() => selectDay(addDays(`${selectedDate.slice(0, 7)}-01`, -1))}>
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <h2 className="text-sm font-semibold capitalize text-foreground">{monthLabel(selectedDate)}</h2>
                <Button type="button" size="icon" variant="ghost" aria-label="Mes siguiente" onClick={() => selectDay(addDays(`${selectedDate.slice(0, 7)}-01`, 32))}>
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
              <div className="overflow-x-auto">
                <div className="min-w-[560px]">
                  <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-semibold uppercase tracking-wide text-text-3">
                    {["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"].map((day) => <div key={day} className="py-1.5">{day}</div>)}
                  </div>
                  <div className="grid grid-cols-7 gap-1.5">
                    {days.map((day) => {
                      const items = scopedVisits.filter((visit) => visit.date === day);
                      const outside = day.slice(0, 7) !== selectedDate.slice(0, 7);
                      const selected = selectedDate === day;
                      const isToday = today === day;
                      return (
                        <button
                          key={day}
                          type="button"
                          onClick={() => selectDay(day)}
                          aria-label={`Seleccionar ${day}`}
                          aria-pressed={selected}
                          aria-current={isToday ? "date" : undefined}
                          className={cn(
                            "flex min-h-[84px] flex-col items-start justify-between rounded-lg border p-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-card",
                            selected
                              ? "border-primary bg-primary-tint ring-1 ring-primary-soft"
                              : isToday
                                ? "border-brand-soft bg-subtle hover:bg-hover"
                                : "border-border bg-card hover:bg-hover",
                            outside && "opacity-50"
                          )}
                        >
                          <span className={cn(
                            "inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-xs font-semibold tabular-nums",
                            isToday && "bg-brand text-brand-fg",
                            selected && !isToday && "text-brand-text"
                          )}>
                            {Number(day.slice(-2))}
                          </span>
                          <div className="w-full space-y-1">
                            {items.slice(0, 2).map((visit) => <div key={visit.id} className="truncate rounded bg-brand-tint px-1.5 py-0.5 text-[10px] font-medium text-brand-text">{visit.time} · {STATUS_LABELS[visit.status]}</div>)}
                            {items.length > 2 && <span className="block text-[10px] text-text-3">+{items.length - 2} más</span>}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}

          {viewTab === "semana" && (
            <div className="ui-panel p-3 sm:p-4">
              <div className="mb-4 flex items-center justify-between gap-3">
                <Button type="button" size="icon" variant="ghost" aria-label="Semana anterior" onClick={() => selectDay(addDays(selectedDate, -7))}>
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <h2 className="text-center text-sm font-semibold text-foreground">Semana del {weekStart} al {weekDays[6]}</h2>
                <Button type="button" size="icon" variant="ghost" aria-label="Semana siguiente" onClick={() => selectDay(addDays(selectedDate, 7))}>
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-7">
                {weekDays.map((day) => {
                  const items = scopedVisits.filter((visit) => visit.date === day);
                  const isToday = today === day;
                  const selected = selectedDate === day;
                  return (
                    <div key={day} className={cn(
                      "rounded-xl border p-2.5",
                      selected ? "border-primary bg-primary-tint" : isToday ? "border-brand-soft bg-subtle" : "border-border bg-subtle"
                    )}>
                      <button
                        type="button"
                        onClick={() => { selectDay(day); setViewTab("dia"); }}
                        aria-label={`Abrir el día ${day}`}
                        aria-current={isToday ? "date" : undefined}
                        className="mb-2 flex w-full items-center justify-between rounded-md px-1 py-1 text-left text-xs font-semibold tabular-nums text-foreground hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <span>{day.slice(5)}</span>
                        {isToday && <span className="rounded-full bg-brand px-2 py-0.5 text-[10px] text-brand-fg">Hoy</span>}
                      </button>
                      <div className="space-y-2">{items.length ? items.map((visit) => renderVisit(visit, true)) : <p className="px-1 py-3 text-center text-[11px] text-text-3">Sin visitas</p>}</div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {viewTab === "dia" && (
            <div className="ui-panel p-3 sm:p-4">
              <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <h2 className="text-sm font-semibold text-foreground">Agenda del día · {selectedDate}</h2>
                <input type="date" aria-label="Seleccionar fecha" value={selectedDate} onChange={(event) => selectDay(event.target.value)} className="ui-control h-9 w-full sm:w-40" />
              </div>
              <div className="space-y-2.5">{dayVisits.length ? dayVisits.map((visit) => renderVisit(visit)) : (
                <p className="rounded-xl border border-dashed border-border-strong bg-subtle px-4 py-8 text-center text-xs text-text-3">No hay visitas registradas para esta fecha.</p>
              )}</div>
            </div>
          )}

          {viewTab === "lista" && (
            <div className="ui-panel p-3 sm:p-4">
              <h2 className="mb-3 text-sm font-semibold text-foreground">Listado completo de visitas ({scopedVisits.length})</h2>
              {scopedVisits.length ? <div className="space-y-2.5">{scopedVisits.map((visit) => renderVisit(visit))}</div> : (
                <p className="rounded-xl border border-dashed border-border-strong bg-subtle px-4 py-8 text-center text-xs text-text-3">No hay visitas que coincidan con el filtro.</p>
              )}
            </div>
          )}
        </div>

        <div className="min-w-0 space-y-5 xl:col-span-4">
          <div className="ui-panel p-4">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground"><CalendarIcon className="h-4 w-4 text-brand-text" /> Citas del {selectedDate}</h3>
            <div className="mt-3 space-y-2.5">{dayVisits.length ? dayVisits.map((visit) => renderVisit(visit, true)) : <p className="text-xs text-text-3">Sin citas agendadas para este día.</p>}</div>
          </div>
          <div className="ui-panel p-4">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground"><Clock className="h-4 w-4 text-success-text" /> Horarios disponibles ({selectedDate})</h3>
            <p className="mt-1 text-[11px] text-text-3">Zona {timezone} · {duration} min</p>
            {slotsLoading ? (
              <div role="status" className="mt-3 grid grid-cols-3 gap-2" aria-label="Consultando disponibilidad">
                {Array.from({ length: 6 }, (_, index) => <div key={index} className="ui-skeleton h-9" />)}
              </div>
            ) : slotsError ? (
              <div role="alert" className="mt-3 rounded-lg border border-danger-soft bg-danger-tint p-3 text-xs text-danger-text">
                <p>{slotsError}</p>
                <button type="button" onClick={() => void loadSlots()} className="mt-2 min-h-8 font-semibold underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Reintentar</button>
              </div>
            ) : slots.length ? (
              <div className="mt-3 grid grid-cols-3 gap-2">
                {slots.map((slot) => <Button key={slot.startUtc} type="button" size="sm" variant="outline" onClick={() => { setSelectedDate(slot.dayIso); setCreateOpen(true); }} className="border-success-soft bg-success-tint text-success-text hover:border-success hover:bg-success-soft hover:text-success-text">{slot.time}</Button>)}
              </div>
            ) : <p className="mt-3 text-xs text-text-3">No quedan huecos libres para este día.</p>}
          </div>
        </div>
      </div>

      <Drawer open={Boolean(selectedVisit)} onClose={() => setSelectedVisitId(null)} title="Ficha de visita inmobiliaria" subtitle={selectedVisit ? `${selectedVisit.date} · ${selectedVisit.time} · ${selectedVisit.timezone ?? timezone}` : ""}>
        {selectedVisit && (
          <div className="space-y-4">
            <div className="flex items-center justify-between"><span className="text-xs font-medium text-text-3">Estatus actual</span><StatusBadge status={selectedVisit.status} size="md" /></div>
            <div className="ui-panel-muted space-y-2 p-3.5 text-xs">
              <p className="flex items-center gap-2 font-semibold text-foreground"><MapPin className="h-4 w-4 shrink-0 text-brand-text" />{properties.find((property) => property.id === selectedVisit.propertyId)?.title ?? "Propiedad no disponible"}</p>
              <p className="flex items-center gap-2 text-text-2"><User className="h-4 w-4 shrink-0 text-text-3" />Prospecto: {leads.find((lead) => lead.id === selectedVisit.leadId)?.name ?? "Sin prospecto"}</p>
              <p className="text-text-2">Asesor: {advisors.find((advisor) => advisor.id === selectedVisit.advisorId)?.name ?? "Sin asignar"}</p>
              <p className="border-t pt-2 text-text-3">{selectedVisit.notes || "Sin notas."}</p>
              {selectedVisit.bookingId && <p className="font-mono text-[11px] text-text-3">Reserva: {selectedVisit.bookingId}</p>}
            </div>
            <div>
              <span className="mb-2 block text-xs font-semibold text-foreground">Cambiar estado de la visita</span>
              <div className="grid grid-cols-2 gap-2">
                {TRANSITIONS[selectedVisit.status].map((status) => (
                  <Button key={status} type="button" size="sm" variant={status === "Cancelada" || status === "Rechazada" ? "destructive" : "outline"} disabled={Boolean(savingStatus)} onClick={async () => { setSavingStatus(status); await onUpdateVisitStatus(selectedVisit.id, status); setSavingStatus(null); }}>
                    {savingStatus === status ? "Guardando…" : STATUS_LABELS[status]}
                  </Button>
                ))}
              </div>
              {TRANSITIONS[selectedVisit.status].length === 0 && <p className="text-xs text-text-3">Esta visita ya está cerrada; su historial se conserva.</p>}
            </div>
            {(selectedVisit.status === "Aprobada" || selectedVisit.status === "Retrasada") && (
              <div className="ui-panel-muted p-3">
                <p className="text-xs font-semibold text-foreground">Reprogramar en {selectedVisit.date}</p>
                <p className="mt-1 text-[11px] text-text-3">Elige un hueco libre del motor de disponibilidad.</p>
                <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                  <select aria-label="Nuevo horario de visita" value={rescheduleSlot} onChange={(event) => setRescheduleSlot(event.target.value)} className="ui-control h-9 min-w-0 flex-1">
                    <option value="">{slotsLoading ? "Consultando…" : "Selecciona horario…"}</option>
                    {slots.filter((slot) => slot.dayIso === selectedVisit.date).map((slot) => <option key={slot.startUtc} value={slot.startUtc}>{slot.time}</option>)}
                  </select>
                  <Button type="button" size="sm" disabled={!rescheduleSlot || Boolean(savingStatus)} onClick={async () => {
                    setSavingStatus("Reprogramada");
                    const moved = await onUpdateVisitStatus(selectedVisit.id, "Reprogramada", rescheduleSlot);
                    const restored = moved ? await onUpdateVisitStatus(selectedVisit.id, "Pendiente") : false;
                    setSavingStatus(null);
                    if (restored) setRescheduleSlot("");
                  }}>{savingStatus === "Reprogramada" ? "Guardando…" : "Guardar"}</Button>
                </div>
              </div>
            )}
          </div>
        )}
      </Drawer>

      {createOpen && (
        <CreateVisitModal
          defaultDate={selectedDate}
          properties={properties}
          leads={leads}
          advisors={advisors}
          activeRole={activeRole}
          defaultAdvisorId={selectedAdvisorId || activeAdvisorId}
          duration={duration}
          slots={slots.filter((slot) => slot.dayIso === selectedDate)}
          slotsLoading={slotsLoading}
          slotsError={slotsError}
          timezone={timezone}
          onClose={() => setCreateOpen(false)}
          onSubmit={onCreateVisit}
          onDurationChange={setDuration}
          onAdvisorChange={setSelectedAdvisorId}
        />
      )}
    </div>
  );
};

const CreateVisitModal: React.FC<{
  defaultDate: string;
  properties: Property[];
  leads: Lead[];
  advisors: Advisor[];
  activeRole: RoleId;
  defaultAdvisorId: string;
  duration: number;
  slots: SlotDto[];
  slotsLoading: boolean;
  slotsError: string | null;
  timezone: string;
  onClose: () => void;
  onSubmit: (visit: Omit<Visit, "id">) => Promise<boolean>;
  onDurationChange: (duration: number) => void;
  onAdvisorChange: (advisorId: string) => void;
}> = ({ defaultDate, properties, leads, advisors, activeRole, defaultAdvisorId, duration, slots, slotsLoading, slotsError, timezone, onClose, onSubmit, onDurationChange, onAdvisorChange }) => {
  const [propertyId, setPropertyId] = useState(properties[0]?.id ?? "");
  const [leadId, setLeadId] = useState(leads[0]?.id ?? "");
  const [advisorId, setAdvisorId] = useState(defaultAdvisorId);
  const [startUtc, setStartUtc] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setAdvisorId(defaultAdvisorId);
  }, [defaultAdvisorId]);
  useEffect(() => {
    setStartUtc((current) => slots.some((slot) => slot.startUtc === current) ? current : "");
  }, [slots]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!propertyId || !startUtc || saving) {
      setError("Selecciona una propiedad y un horario disponible.");
      return;
    }
    setSaving(true);
    setError(null);
    const saved = await onSubmit({
      propertyId,
      listingId: properties.find((property) => property.id === propertyId)?.listings.find((listing) => listing.status === "activa")?.id ?? null,
      leadId,
      advisorId,
      kind: "visita",
      scheduledAtUtc: startUtc,
      date: defaultDate,
      time: slots.find((slot) => slot.startUtc === startUtc)?.time ?? "",
      durationMin: duration,
      status: "Pendiente",
      notes: notes.trim(),
      timezone,
    });
    setSaving(false);
    if (saved) onClose();
    else setError("No se guardó la visita. Revisa el mensaje de error e inténtalo de nuevo.");
  }

  return (
    <Modal open onClose={saving ? () => {} : onClose} title="Agendar nueva visita" size="md">
      <form onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block"><span className="mb-1.5 block text-xs font-medium text-text-2">Propiedad</span><select aria-label="Propiedad" required value={propertyId} onChange={(event) => setPropertyId(event.target.value)} className="ui-control">{properties.map((property) => <option key={property.id} value={property.id}>{property.title}</option>)}</select></label>
          <label className="block"><span className="mb-1.5 block text-xs font-medium text-text-2">Prospecto</span><select aria-label="Prospecto" value={leadId} onChange={(event) => setLeadId(event.target.value)} className="ui-control"><option value="">Sin prospecto</option>{leads.map((lead) => <option key={lead.id} value={lead.id}>{lead.name}</option>)}</select></label>
          <label className="block sm:col-span-2"><span className="mb-1.5 block text-xs font-medium text-text-2">Asesor</span><select aria-label="Asesor" required disabled={activeRole !== "administrador"} value={advisorId} onChange={(event) => { setAdvisorId(event.target.value); onAdvisorChange(event.target.value); }} className="ui-control disabled:cursor-not-allowed disabled:bg-subtle disabled:text-text-3">{advisors.filter((advisor) => advisor.active).map((advisor) => <option key={advisor.id} value={advisor.id}>{advisor.name}</option>)}</select></label>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block"><span className="mb-1.5 block text-xs font-medium text-text-2">Fecha ({timezone})</span><input type="text" readOnly value={defaultDate} className="ui-control cursor-not-allowed bg-subtle text-text-3" /></label>
          <label className="block"><span className="mb-1.5 block text-xs font-medium text-text-2">Duración</span><select value={duration} onChange={(event) => onDurationChange(Number(event.target.value))} className="ui-control">{[30, 45, 60, 90, 120].map((minutes) => <option key={minutes} value={minutes}>{minutes} min</option>)}</select></label>
        </div>
        <label className="block"><span className="mb-1.5 block text-xs font-medium text-text-2">Horario disponible</span><select aria-label="Horario disponible" required value={startUtc} onChange={(event) => setStartUtc(event.target.value)} disabled={slotsLoading || Boolean(slotsError)} className="ui-control disabled:cursor-not-allowed disabled:bg-subtle disabled:text-text-3"><option value="">{slotsLoading ? "Consultando…" : slots.length ? "Selecciona un horario…" : "Sin horarios libres"}</option>{slots.map((slot) => <option key={slot.startUtc} value={slot.startUtc}>{slot.time}</option>)}</select>{slotsError && <span role="alert" className="mt-1.5 block text-[11px] text-danger-text">{slotsError}</span>}</label>
        <label className="block"><span className="mb-1.5 block text-xs font-medium text-text-2">Notas</span><textarea rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Instrucciones de acceso o comentarios..." className="ui-control h-auto min-h-20 py-2" /></label>
        {error && <p role="alert" className="rounded-lg border border-danger-soft bg-danger-tint p-3 text-xs text-danger-text">{error}</p>}
        <div className="flex flex-col-reverse gap-2 border-t pt-4 sm:flex-row sm:justify-end">
          <Button type="button" size="sm" variant="outline" disabled={saving} onClick={onClose}>Cancelar</Button>
          <Button type="submit" size="sm" disabled={saving || slotsLoading || !startUtc}>{saving ? "Guardando…" : "Guardar visita"}</Button>
        </div>
      </form>
    </Modal>
  );
};
