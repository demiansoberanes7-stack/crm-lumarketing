"use client";

import { useEffect, useRef, useState } from "react";
import { Ellipsis } from "lucide-react";

/** Acciones secundarias del formulario, junto al botón principal. */
export function FormActionsMenu({ actions, disabled }: { actions: Array<{ label: string; run: () => void }>; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", onKey); };
  }, [open]);
  return (
    <div ref={box} className="relative !block shrink-0">
      <button type="button" aria-label="Más acciones" aria-haspopup="menu" aria-expanded={open} disabled={disabled} onClick={() => setOpen(!open)} className="grid h-12 w-12 place-items-center rounded-xl border border-border-strong bg-card hover:border-foreground disabled:opacity-50">
        <Ellipsis className="h-5 w-5" aria-hidden />
      </button>
      {open && (
        <div role="menu" className="absolute bottom-full right-0 z-30 mb-2 w-max min-w-52 rounded-xl border bg-card p-1 shadow-xl">
          {actions.map(({ label, run }) => (
            <button key={label} type="button" role="menuitem" onClick={() => { setOpen(false); run(); }} className="flex min-h-11 w-full items-center rounded-lg px-3 text-left text-sm font-medium hover:bg-accent">{label}</button>
          ))}
        </div>
      )}
    </div>
  );
}
