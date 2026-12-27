"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { activityTypeColor } from "@/lib/agenda/activity-types";
import type { DayListItem } from "@/components/agenda/day-list";
import { dayLabelFullISO, monthDaysISO, monthLabelISO } from "@/lib/agenda/view-model";
import { cn } from "@/lib/utils";

/** El mes en pequeño, para el teléfono: puntos en los días con citas; al tocar uno se ven las suyas. */
export function MonthMini({ anchor, today, selected, items, onSelect, onMove, onToday }: {
  anchor: string;
  today: string;
  selected: string;
  items: DayListItem[];
  onSelect: (dayIso: string) => void;
  onMove: (delta: number) => void;
  onToday: () => void;
}) {
  const month = anchor.slice(0, 7);
  const days = monthDaysISO(anchor);
  // La sexta semana suele ser entera del mes siguiente: sobra.
  const shown = days.filter((_, index) => days.slice(index - (index % 7), index - (index % 7) + 7).some((day) => day.startsWith(month)));
  const step = "grid h-11 w-11 place-items-center rounded-[12px] text-text-2 active:bg-accent";
  return (
    <section aria-label="Calendario del mes" data-month-mini className="rounded-[16px] border bg-card p-3 shadow-xs">
      <div className="flex items-center gap-1 pl-1">
        <h2 className="min-w-0 flex-1 text-base font-semibold first-letter:uppercase">{monthLabelISO(anchor)}</h2>
        <button type="button" aria-label="Mes anterior" className={step} onClick={() => onMove(-1)}><ChevronLeft className="h-5 w-5" aria-hidden /></button>
        <button type="button" className="h-11 rounded-[12px] border border-border-strong px-3.5 text-sm font-semibold active:bg-accent" onClick={onToday}>Hoy</button>
        <button type="button" aria-label="Mes siguiente" className={step} onClick={() => onMove(1)}><ChevronRight className="h-5 w-5" aria-hidden /></button>
      </div>
      <div className="mt-1 grid grid-cols-7 text-center text-xs font-semibold text-text-2" aria-hidden>
        {["L", "M", "M", "J", "V", "S", "D"].map((letter, index) => <span key={index} className="py-1.5">{letter}</span>)}
      </div>
      <div className="grid grid-cols-7 justify-items-center">
        {shown.map((day) => {
          if (!day.startsWith(month)) return <span key={day} className="h-[46px]" aria-hidden />;
          const own = items.filter((item) => item.dayIso === day);
          const active = day === selected;
          return (
            <button
              key={day}
              type="button"
              data-day={day}
              aria-pressed={active}
              aria-current={day === today ? "date" : undefined}
              aria-label={`${dayLabelFullISO(day)}, ${own.length === 0 ? "sin citas" : own.length === 1 ? "1 cita" : `${own.length} citas`}`}
              onClick={() => onSelect(day)}
              className={cn(
                "flex h-[46px] w-full max-w-[46px] flex-col items-center rounded-[12px] pt-2.5 text-[15px] leading-none tabular-nums",
                active ? "bg-brand font-bold text-brand-fg" : "active:bg-accent",
                day === today && !active && "font-bold ring-1 ring-inset ring-border-strong"
              )}
            >
              {Number(day.slice(8))}
              <span className="mt-1.5 flex h-1.5 gap-[3px]" aria-hidden>
                {own.slice(0, 3).map((item) => <span key={item.id} className={cn("h-1.5 w-1.5 rounded-full", active && "ring-1 ring-brand-fg")} style={{ backgroundColor: activityTypeColor(item.activityType ?? "cita") }} />)}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
