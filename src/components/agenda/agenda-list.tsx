"use client";

import { useState } from "react";
import { ChevronRight } from "lucide-react";
import type { DayListItem } from "@/components/agenda/day-list";
import { activityTypeColor } from "@/lib/agenda/activity-types";
import { dayLabelFullISO, hhmm } from "@/lib/agenda/view-model";
import { cn } from "@/lib/utils";

/** El mes como lista de citas por día: en el teléfono la rejilla solo mostraba horas. */
export function AgendaList({ items, today, onOpen }: {
  items: DayListItem[];
  today: string;
  onOpen: (id: string) => void;
}) {
  const [showPast, setShowPast] = useState(false);
  const days = [...new Set(items.map((item) => item.dayIso))].sort();
  const past = days.filter((day) => day < today);
  const coming = days.filter((day) => day >= today);
  // Un mes ya pasado se muestra entero; en el actual, lo anterior se pide.
  const collapsed = past.length > 0 && coming.length > 0 && !showPast;
  const pastCount = items.filter((item) => item.dayIso < today).length;

  if (items.length === 0) return null;
  return (
    <div className="space-y-4" data-agenda-list>
      {past.length > 0 && coming.length > 0 && (
        <button type="button" aria-expanded={showPast} onClick={() => setShowPast((value) => !value)} className="min-h-11 w-full rounded-lg border bg-card px-3 text-sm font-semibold text-text-2">
          {showPast ? "Ocultar anteriores" : `Ver ${pastCount} ${pastCount === 1 ? "anterior" : "anteriores"}`}
        </button>
      )}
      {(collapsed ? coming : days).map((day) => (
        <section key={day} aria-label={dayLabelFullISO(day)}>
          <h3 className="mb-1.5 px-1 text-sm font-bold first-letter:uppercase">
            {day === today ? "Hoy, " : ""}{dayLabelFullISO(day)}
          </h3>
          <ul className="divide-y rounded-xl border bg-card">
            {items.filter((item) => item.dayIso === day).map((item) => (
              <li key={item.id}>
                <button type="button" disabled={!item.canOpen} onClick={() => onOpen(item.id)} className="flex min-h-14 w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-accent disabled:cursor-default">
                  <span className="w-12 shrink-0 text-sm font-bold tabular-nums">{hhmm(item.startMinutes)}</span>
                  <span className="h-9 w-1 shrink-0 rounded-full" style={{ backgroundColor: activityTypeColor(item.activityType ?? "cita") }} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className={cn("block break-words text-sm font-semibold", item.tone === "cancelada" && "line-through opacity-60")}>{item.label}</span>
                    {(item.sub || item.statusLabel) && <span className="block break-words text-[13px] text-text-2">{[item.sub, item.statusLabel].filter(Boolean).join(" · ")}</span>}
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
