"use client";

import { ChevronRight } from "lucide-react";
import { ItemNotes, type DayListItem } from "@/components/agenda/day-list";
import { activityTypeColor } from "@/lib/agenda/activity-types";
import { dayLabelFullISO, hhmm } from "@/lib/agenda/view-model";
import { Pill } from "@/components/phone-list";
import { cn } from "@/lib/utils";

/** Citas por día, en renglones: en el teléfono la rejilla solo mostraba horas. */
export function AgendaList({ items, today, onOpen }: {
  items: DayListItem[];
  today: string;
  onOpen: (id: string) => void;
}) {
  if (items.length === 0) return null;
  const days = [...new Set(items.map((item) => item.dayIso))].sort();
  return (
    <div className="space-y-5" data-agenda-list>
      {days.map((day) => (
        <section key={day} aria-label={dayLabelFullISO(day)}>
          <h3 className="mb-2 text-base font-bold first-letter:uppercase">
            {day === today ? "Hoy, " : ""}{dayLabelFullISO(day)}
          </h3>
          <ul className="divide-y overflow-hidden rounded-[16px] border bg-card shadow-xs">
            {items.filter((item) => item.dayIso === day).map((item) => (
              <li key={item.id}>
                <button type="button" disabled={!item.canOpen} onClick={() => onOpen(item.id)} className="flex min-h-16 w-full items-center gap-3 px-3.5 py-3 text-left active:bg-accent disabled:cursor-default">
                  <span className="w-12 shrink-0 text-[15px] font-bold tabular-nums">{hhmm(item.startMinutes)}</span>
                  <span className="h-10 w-1 shrink-0 rounded-full" style={{ backgroundColor: activityTypeColor(item.activityType ?? "cita") }} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className={cn("block break-words text-[15px] font-semibold leading-snug", item.tone === "cancelada" && "line-through opacity-60")}>{item.label}</span>
                    {item.sub && <span className="block break-words text-[13px] text-text-2">{item.sub}</span>}
                    <ItemNotes notes={item.notes} />
                    {item.statusLabel && <span className="mt-1.5 block"><Pill>{item.statusLabel}</Pill></span>}
                  </span>
                  {item.canOpen && <ChevronRight className="h-4 w-4 shrink-0 text-text-3" aria-hidden />}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
