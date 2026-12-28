"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Plus, Trash2, X } from "lucide-react";
import type { GridBlock } from "@/components/agenda/calendar-grid";
import { Button } from "@/components/ui/button";
import { activityTypeColor } from "@/lib/agenda/activity-types";
import { dayLabelFullISO, hhmm } from "@/lib/agenda/view-model";
import { cn } from "@/lib/utils";

export type DayListItem = GridBlock & {
  statusLabel?: string;
  /** Notas de la cita, en un renglón. `null` si no tiene; sin definir si no aplica. */
  notes?: string | null;
  /** Una deuda no tiene pantalla de detalle a la que ir desde aquí. */
  canOpen: boolean;
  /** Tareas y deudas se borran en su propio módulo: el calendario solo las refleja. */
  canDelete: boolean;
};

/** Dos renglones bastan para reconocer la cita; completas se leen al abrirla. */
export function ItemNotes({ notes }: { notes?: string | null }) {
  if (notes === undefined) return null;
  return <span data-item-notes className={cn("mt-0.5 line-clamp-2 break-words text-[13px]", notes ? "text-text-2" : "text-text-3")}>{notes ?? "Sin notas"}</span>;
}

/** Todo lo de un día, sin el tope de tres que impone la casilla del mes. */
export function DayList({
  dayIso,
  items,
  filtered,
  busy,
  error,
  onOpen,
  onDelete,
  onAdd,
  onClose,
}: {
  dayIso: string;
  items: DayListItem[];
  /** Hay un filtro o una búsqueda: la lista puede no ser todo el día. */
  filtered: boolean;
  busy: boolean;
  error: string | null;
  onOpen: (id: string) => void;
  onDelete: (id: string) => Promise<boolean>;
  onAdd: () => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    panel.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  async function remove(id: string) {
    if (await onDelete(id)) {
      setConfirmingId(null);
      panel.current?.focus();
    }
  }

  return (
    <div
      className="sheet-overlay fixed inset-0 z-[70] flex items-end justify-center bg-overlay p-3 sm:items-center sm:p-5"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="sheet sheet-flush flex max-h-[92dvh] w-full max-w-lg flex-col rounded-xl border border-border bg-card shadow-pop outline-none"
      >
        <div className="sheet-head flex items-start justify-between gap-3 border-b px-4 py-4 sm:px-5">
          <div className="min-w-0">
            <h3 id={titleId} className="text-base font-semibold first-letter:uppercase">
              {dayLabelFullISO(dayIso)}
            </h3>
            <p className="mt-0.5 text-sm text-text-2">
              {items.length === 1 ? "1 actividad" : `${items.length} actividades`}
              {filtered && " con el filtro o la búsqueda actual"}
            </p>
          </div>
          <Button size="icon" variant="ghost" onClick={onClose} aria-label="Cerrar">
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
          {error && (
            <p role="alert" className="mb-3 rounded-lg bg-danger-tint px-3 py-2 text-sm text-danger-text">
              {error}
            </p>
          )}
          {items.length === 0 ? (
            <p className="py-4 text-sm text-text-3">No hay nada agendado este día.</p>
          ) : (
            <ul className="space-y-2">
              {items.map((item) => {
                const content = (
                  <>
                    <span className="flex items-center gap-2 text-xs tabular-nums text-text-2">
                      {item.activityType && (
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: activityTypeColor(item.activityType) }}
                          aria-hidden
                        />
                      )}
                      {hhmm(item.startMinutes)} – {hhmm(item.endMinutes)}
                      {item.statusLabel && ` · ${item.statusLabel}`}
                    </span>
                    <span className="mt-1 block break-words text-sm font-semibold">{item.label}</span>
                    {item.sub && <span className="mt-0.5 block break-words text-sm text-text-2">{item.sub}</span>}
                    <ItemNotes notes={item.notes} />
                    {item.meta && <span className="mt-0.5 block break-words text-xs text-text-3">{item.meta}</span>}
                  </>
                );
                return (
                  <li key={item.id} className="relative rounded-lg border">
                    {item.canOpen ? (
                      <button
                        type="button"
                        onClick={() => onOpen(item.id)}
                        className="block w-full rounded-lg p-3 pr-14 text-left hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {content}
                      </button>
                    ) : (
                      <div className="p-3">{content}</div>
                    )}
                    {item.canDelete && (
                      <button
                        type="button"
                        disabled={busy}
                        aria-label={`Eliminar ${item.label}`}
                        title="Eliminar"
                        onClick={() => setConfirmingId(item.id)}
                        className="absolute right-1 top-1 flex h-11 w-11 items-center justify-center rounded-lg text-text-3 hover:bg-danger-tint hover:text-danger-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden />
                      </button>
                    )}
                    {confirmingId === item.id && (
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2">
                        <span className="text-sm">¿Eliminar? No se puede deshacer.</span>
                        <span className="flex gap-2">
                          <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirmingId(null)}>
                            No
                          </Button>
                          <Button size="sm" variant="destructive" autoFocus disabled={busy} onClick={() => void remove(item.id)}>
                            {busy ? "Eliminando…" : "Sí, eliminar"}
                          </Button>
                        </span>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="sheet-foot border-t px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3 sm:px-5">
          <Button className="h-11 w-full" onClick={onAdd}>
            <Plus className="h-4 w-4" aria-hidden />
            Agregar cita este día
          </Button>
        </div>
      </div>
    </div>
  );
}
