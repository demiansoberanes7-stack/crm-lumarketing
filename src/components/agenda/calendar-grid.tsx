"use client";

import { cn } from "@/lib/utils";
import { activityTypeColor, type ActivityTypeId } from "@/lib/agenda/activity-types";
import {
  clipToDay,
  dayLabelFullISO,
  groupByDay,
  hoursRange,
  hhmm,
  monthDaysISO,
  weekDaysISO,
  weekdayIndexOf,
  WEEKDAY_LABELS,
  type AgendaView,
  type BlockTone,
} from "@/lib/agenda/view-model";

/**
 * La rejilla del calendario, extraída del `CalendarView` de Pendientes y
 * parametrizada: recibe BLOQUES con su inicio y su fin en minutos de pared, no
 * tareas de un dominio concreto. Así la pueden usar Citas hoy y cualquier otra
 * vista mañana sin reescribir la geometría.
 *
 * Todo lo que entra aquí ya viene convertido por el servidor
 * (`dayIso`/`startMinutes`/`endMinutes` en la zona de quien mira). El componente
 * NO hace aritmética de zona horaria: es la trampa que desplaza las citas seis
 * horas cuando el navegador del operador no está en la zona del negocio.
 */

export type GridBlock = {
  id: string;
  dayIso: string;
  startMinutes: number;
  endMinutes: number;
  label: string;
  sub?: string;
  meta?: string;
  tone: BlockTone;
  activityType?: ActivityTypeId;
};

export type GridFreeSlot = {
  id: string;
  dayIso: string;
  startMinutes: number;
  endMinutes: number;
};

/** 56 px por hora: caben dos renglones de texto en la vista semanal. */
const HOUR_PX = 56;

const TONE_CLASS: Record<BlockTone, string> = {
  agendada: "bg-warning-tint border-warning-soft text-warning-text",
  realizada: "bg-success-tint border-success-soft text-success-text",
  concluida: "bg-subtle border-border text-text-2",
  no_show: "bg-warning-tint border-warning-soft text-warning-text",
  cancelada: "bg-subtle border-border text-text-3 line-through",
  bloqueo: "bg-danger-tint border-danger-soft text-danger-text",
  libre: "bg-card border-brand-soft text-brand-text",
};

type GridProps = {
  /** Día ISO (YYYY-MM-DD) alrededor del cual se pinta, ya en la zona del negocio. */
  anchor: string;
  today: string;
  blocks: GridBlock[];
  free: GridFreeSlot[];
  /** Seleccionar una cita existente. */
  onSelect: (id: string) => void;
  /** Empezar una cita en el hueco que se pinchó. */
  onPick: (dayIso: string, startMinutes: number) => void;
  /** Ver todo lo de un día. */
  onOpenDay: (dayIso: string) => void;
  selectedId?: string | null;
  className?: string;
};

export function CalendarGrid({ view, ...props }: GridProps & { view: AgendaView }) {
  if (view === "month") return <MonthGrid {...props} />;
  return (
    <TimeGrid
      {...props}
      days={view === "week" ? weekDaysISO(props.anchor) : [props.anchor]}
    />
  );
}

/* ------------------------------------------------------------------ Mes */

function MonthGrid({
  anchor,
  today,
  blocks,
  free,
  onSelect,
  onOpenDay,
  selectedId,
  className,
}: GridProps) {
  const days = monthDaysISO(anchor);
  const byDay = groupByDay(blocks);
  const freeByDay = groupByDay(free);
  const month = anchor.slice(0, 7);

  return (
    <div className={cn("overflow-x-auto", className)}>
      <div className="grid sm:min-w-[640px] grid-cols-7 rounded-md border-l border-t text-sm">
        {WEEKDAY_LABELS.map((label) => (
          <div
            key={label}
            className="border-b border-r bg-subtle px-0.5 py-2 text-center sm:p-2 text-xs font-medium text-text-3"
          >
            {label}
          </div>
        ))}
        {days.map((day) => {
          const items = byDay[day] ?? [];
          const openSlots = freeByDay[day] ?? [];
          const outside = day.slice(0, 7) !== month;
          return (
            <div
              key={day}
              className={cn(
                "relative min-h-[72px] min-w-0 border-b border-r p-0.5 align-top sm:min-h-[112px] sm:p-1",
                outside ? "bg-subtle text-text-3" : "bg-card",
                day === today && "ring-1 ring-inset ring-brand-soft"
              )}
            >
              <div className="mb-1 flex items-center justify-between gap-1">
                {/* El `after` cubre la casilla: tocar cualquier espacio vacío abre el día. */}
                <button
                  type="button"
                  onClick={() => onOpenDay(day)}
                  aria-label={`Ver el ${dayLabelFullISO(day)}: ${items.length === 1 ? "1 actividad" : `${items.length} actividades`}`}
                  className={cn(
                    "min-h-7 min-w-7 rounded-sm px-1 text-xs font-semibold after:absolute after:inset-0 after:content-[''] hover:after:bg-foreground/[0.03] sm:min-h-0 sm:min-w-0",
                    day === today ? "text-brand" : "text-text-2"
                  )}
                >
                  {Number(day.slice(8, 10))}
                </button>
                {openSlots.length > 0 && (
                  <span className="hidden text-[11px] text-brand-text sm:inline">
                    {openSlots.length} libres
                  </span>
                )}
              </div>
              <div className="space-y-1">
                {items.slice(0, 3).map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => onSelect(b.id)}
                    className={cn(
                      "relative block w-full truncate rounded-sm border px-0.5 py-1 text-center text-[11px] sm:px-1 sm:py-0.5 sm:text-left",
                      TONE_CLASS[b.tone],
                      selectedId === b.id && "ring-1 ring-brand"
                    )}
                    aria-label={`${hhmm(b.startMinutes)} ${b.label}`}
                    title={`${hhmm(b.startMinutes)} ${b.label}${b.meta ? ` · ${b.meta}` : ""}`}
                  >
                    <span className="block truncate">
                      {b.activityType && <span className="mr-1 hidden h-2 w-2 rounded-full sm:inline-block" style={{ backgroundColor: activityTypeColor(b.activityType) }} aria-hidden />}
                      {/* En el teléfono caben siete columnas si solo va la hora; tocarla abre la cita. */}
                      {hhmm(b.startMinutes)}<span className="hidden sm:inline"> {b.label}</span>
                    </span>
                    {b.meta ? <span className="hidden truncate sm:block text-[10px] opacity-75">{b.meta}</span> : null}
                  </button>
                ))}
                {items.length > 3 && (
                  <span className="block px-1 text-[11px] text-text-3">
                    +{items.length - 3} más
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------- Semana / Día */

function TimeGrid({
  today,
  blocks,
  free,
  onSelect,
  onPick,
  onOpenDay,
  selectedId,
  className,
  days,
}: GridProps & { days: string[] }) {
  const { hours } = hoursRange(
    [...blocks, ...free].map((b) => ({
      startMinutes: b.startMinutes,
      endMinutes: b.endMinutes,
    })),
    [8, 20]
  );
  const dayStart = (hours[0] ?? 8) * 60;
  const heightPx = hours.length * HOUR_PX;
  const byDay = groupByDay(blocks);
  const freeByDay = groupByDay(free);
  const top = (minutes: number) =>
    ((Math.max(dayStart, Math.min(1440, minutes)) - dayStart) / 60) * HOUR_PX;

  return (
    <div className={cn("overflow-x-auto", className)}>
      <div
        className="grid rounded-md border-l border-t text-sm"
        style={{
          gridTemplateColumns: `56px repeat(${days.length}, minmax(${
            days.length === 1 ? "0" : "120px"
          }, 1fr))`,
          minWidth: days.length === 1 ? undefined : `${56 + days.length * 120}px`,
        }}
      >
        <div className="bg-subtle">
          {/* Spacer de la cabecera: la misma altura que la fila de días de las
              columnas, para que las etiquetas de hora caigan EN SU renglón. Sin
              esto, la columna de horas sube ~50px más que las rejillas. */}
          <div className="h-14 border-b" aria-hidden="true" />
          {hours.map((h) => (
            <div
              key={h}
              style={{ height: HOUR_PX }}
              className="border-b px-2 pt-1 text-xs text-text-3"
            >
              {hhmm(h * 60)}
            </div>
          ))}
        </div>

        {days.map((day) => {
          const dayBlocks = byDay[day] ?? [];
          const dayFree = freeByDay[day] ?? [];
          const weekday = WEEKDAY_LABELS[weekdayIndexOf(day)] ?? "";
          return (
            <div key={day} className="border-l">
              <button
                type="button"
                onClick={() => onOpenDay(day)}
                aria-label={`Ver el ${dayLabelFullISO(day)}`}
                className={cn(
                  "flex h-14 w-full flex-col items-center justify-center border-b text-center hover:bg-accent",
                  day === today ? "bg-brand-tint" : "bg-subtle"
                )}
              >
                <span className="text-xs text-text-3">{weekday}</span>
                <span
                  className={cn(
                    "text-sm font-medium",
                    day === today ? "text-brand" : ""
                  )}
                >
                  {Number(day.slice(8, 10))}
                </span>
              </button>

              <div className="relative" style={{ height: heightPx }}>
                {/* Un botón por hora: agendar en el hueco que se ve vacío. */}
                {hours.map((h) => (
                  <button
                    key={h}
                    type="button"
                    onClick={() => onPick(day, h * 60)}
                    aria-label={`Agendar ${weekday} ${day.slice(8, 10)} a las ${hhmm(
                      h * 60
                    )}`}
                    style={{ top: (h - dayStart / 60) * HOUR_PX, height: HOUR_PX }}
                    className="absolute inset-x-0 border-b hover:bg-accent"
                  />
                ))}

                {/* Los huecos libres van bajo las citas: se ven donde no hay nada
                    ocupado y queda dónde pinchar para agendar. */}
                {dayFree.map((slot) => {
                  const clip = clipToDay(slot);
                  if (!clip) return null;
                  return (
                    <button
                      key={slot.id}
                      type="button"
                      onClick={() => onPick(day, slot.startMinutes)}
                      className={cn(
                        "absolute inset-x-0.5 overflow-hidden rounded-sm border border-dashed px-1 text-left text-[11px]",
                        TONE_CLASS.libre
                      )}
                      style={{
                        top: top(slot.startMinutes),
                        height: Math.max(14, (clip.heightMinutes / 60) * HOUR_PX - 2),
                      }}
                      title={`Libre a las ${hhmm(slot.startMinutes)}`}
                    >
                      {hhmm(slot.startMinutes)}
                    </button>
                  );
                })}

                {dayBlocks.map((b) => {
                  const clip = clipToDay(b);
                  if (!clip) return null;
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => onSelect(b.id)}
                      className={cn(
                        "absolute inset-x-0.5 overflow-hidden rounded-md border px-1 py-0.5 text-left text-xs",
                        TONE_CLASS[b.tone],
                        selectedId === b.id && "ring-2 ring-brand"
                      )}
                      style={{
                        top: top(b.startMinutes),
                        height: Math.max(
                          18,
                          (clip.heightMinutes / 60) * HOUR_PX - 2
                        ),
                      }}
                      title={`${hhmm(b.startMinutes)}–${hhmm(b.endMinutes)} ${b.label}`}
                    >
                      <span className="block truncate font-medium">
                        {b.activityType && <span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ backgroundColor: activityTypeColor(b.activityType) }} aria-hidden />}
                        {b.label}
                      </span>
                      <span className="block truncate text-[11px] opacity-80">
                        {hhmm(b.startMinutes)}
                        {b.sub ? ` · ${b.sub}` : ""}
                        {b.meta ? ` · ${b.meta}` : ""}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
