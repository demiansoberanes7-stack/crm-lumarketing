"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { Check } from "lucide-react";
import { SHEET_LIMITS } from "@/lib/spreadsheet/model";
import { cn } from "@/lib/utils";
import type { Cell, SelectionInfo } from "./workbook";

/**
 * Lo que contiene la celda elegida. En el teléfono es donde se escribe: queda
 * pegada arriba del teclado y la hoja no tiene que moverse para hacer lugar.
 */
export function CellBar({ info, editable, phone, field, onCommit, onNext, onDone }: {
  info: SelectionInfo | null; editable: boolean; phone: boolean; field: RefObject<HTMLTextAreaElement | null>;
  onCommit: (cell: Cell, value: string) => void; onNext: () => void; onDone: () => void;
}) {
  // El borrador recuerda su celda: al tocar otra, la selección cambia antes de que el campo pierda el foco.
  const [draft, setDraft] = useState<(Cell & { text: string }) | null>(null);
  const [focused, setFocused] = useState(false);
  const cell = info?.cell;
  const own = draft && cell && draft.x === cell.x && draft.y === cell.y ? draft : null;
  const value = own?.text ?? info?.raw ?? "";
  const commit = () => { if (draft) onCommit(draft, draft.text); setDraft(null); };
  const commitRef = useRef(commit);
  commitRef.current = commit;
  useEffect(() => { if (draft && !own) commitRef.current(); }, [draft, own]);

  const rows = value.split("\n").reduce((total, line) => total + Math.max(1, Math.ceil(line.length / (phone ? 30 : 120))), 0);
  return <div className={cn("flex shrink-0 items-end gap-2 bg-background px-2 py-1 sm:px-4", phone ? "border-t py-1.5" : "border-b")}>
    <span data-sheet-cell className={cn("min-w-14 rounded-md bg-secondary px-2 text-center font-mono text-xs", phone ? "py-3" : "mb-1 py-1")}>{info?.name ?? "—"}</span>
    <textarea ref={field} aria-label="Contenido de la celda" value={value} rows={Math.min(phone ? 4 : 3, rows)} readOnly={!editable || !info} maxLength={SHEET_LIMITS.cell} enterKeyHint="next"
      placeholder={!info ? "Toca una celda" : editable && phone ? "Escribe aquí" : ""}
      onFocus={() => setFocused(true)} onChange={(event) => { if (cell) setDraft({ ...cell, text: event.target.value }); }}
      onBlur={() => { setFocused(false); commit(); }}
      onKeyDown={(event) => {
        if (event.key === "Escape") { setDraft(null); event.preventDefault(); onDone(); }
        if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); commit(); if (phone) onNext(); else onDone(); }
      }}
      className={cn("min-w-0 flex-1 resize-none focus:outline-none [@media(pointer:coarse)]:text-base", phone ? "min-h-10 rounded-xl border bg-subtle px-3 py-2 leading-6 focus:border-primary" : "bg-transparent py-1.5 font-mono text-[13px] leading-5")} />
    {phone && editable && focused && <button type="button" aria-label="Listo" title="Listo" onPointerDown={(event) => event.preventDefault()} onClick={() => { commit(); field.current?.blur(); }}
      className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground"><Check className="h-5 w-5" /></button>}
  </div>;
}
