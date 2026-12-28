"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { ChevronDown, Download, FileText, Megaphone } from "lucide-react";

/** Borde izquierdo de lo que recorta el menú: la tarjeta que lo contiene o la pantalla. */
function clipLeft(element: HTMLElement): number {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    if (getComputedStyle(parent).overflowX !== "visible") return Math.max(0, parent.getBoundingClientRect().left);
  }
  return 0;
}

export function DownloadMenu({
  onFicha,
  onFlyer,
  disabled = false,
  label = "Descargar",
  compact = false,
}: {
  onFicha: () => void;
  onFlyer: () => void;
  disabled?: boolean;
  label?: string;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [alignLeft, setAlignLeft] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  // Se abre hacia la izquierda; si ahí se corta, hacia la derecha.
  useLayoutEffect(() => {
    if (!open || !menu.current?.parentElement) return;
    const right = menu.current.parentElement.getBoundingClientRect().right;
    setAlignLeft(right - menu.current.offsetWidth < clipLeft(menu.current));
  }, [open]);
  function select(action: () => void) { setOpen(false); action(); }
  return <div className="relative inline-flex" onClick={(event) => event.stopPropagation()}>
    <button type="button" aria-haspopup="menu" aria-expanded={open} aria-label={`${label}: elegir archivo`} title="Elegir tipo de descarga" disabled={disabled} onClick={() => setOpen((value) => !value)} className={`inline-flex items-center gap-1 rounded-md border bg-card text-sm hover:bg-accent disabled:opacity-50 ${compact ? "h-8 w-8 justify-center border-0 p-1.5" : "px-2.5 py-1.5"}`}>
      {compact ? <Download className="h-4 w-4" /> : label}<ChevronDown className="h-3.5 w-3.5" />
    </button>
    {open && <div ref={menu} role="menu" className={`absolute ${alignLeft ? "left-0" : "right-0"} top-full z-30 mt-1 w-max min-w-48 rounded-lg border bg-card p-1 shadow-xl`}>
      <button type="button" role="menuitem" onClick={() => select(onFicha)} className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-accent"><FileText className="h-4 w-4" /> Ficha técnica PDF</button>
      <button type="button" role="menuitem" onClick={() => select(onFlyer)} className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-accent"><Megaphone className="h-4 w-4" /> Volante publicitario</button>
    </div>}
  </div>;
}
