"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Botón con panel. Va en `fixed` porque la barra se desplaza de lado y recortaría un panel `absolute`. */
export function Menu({ label, icon, children, disabled, className, width = 220 }: {
  label: string; icon: ReactNode; children: (close: () => void) => ReactNode; disabled?: boolean; className?: string; width?: number;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number; maxHeight: number } | null>(null);

  useEffect(() => {
    if (!at) return;
    const outside = (event: Event) => {
      if (event.target instanceof Node && (panel.current?.contains(event.target) || button.current?.contains(event.target))) return;
      setAt(null);
    };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") { setAt(null); button.current?.focus(); } };
    const resize = () => setAt(null);
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", escape);
    window.addEventListener("resize", resize);
    // Al desplazar la pantalla se separaría de su botón.
    document.addEventListener("scroll", outside, true);
    return () => { document.removeEventListener("pointerdown", outside, true); document.removeEventListener("keydown", escape); window.removeEventListener("resize", resize); document.removeEventListener("scroll", outside, true); };
  }, [at]);

  function toggle() {
    if (at) return setAt(null);
    const box = button.current!.getBoundingClientRect();
    const below = window.innerHeight - box.bottom - 12;
    const up = below < 240 && box.top > below;
    const maxHeight = Math.min(420, up ? box.top - 12 : below);
    setAt({ left: Math.max(8, Math.min(box.left, window.innerWidth - width - 8)), top: up ? -1 * (window.innerHeight - box.top + 4) : box.bottom + 4, maxHeight });
  }

  return <>
    <button ref={button} type="button" title={label} aria-label={label} aria-haspopup="menu" aria-expanded={!!at} disabled={disabled} onClick={toggle}
      className={cn("inline-flex h-8 shrink-0 items-center gap-1 rounded-md px-2 text-xs font-medium hover:bg-accent disabled:opacity-40", at && "bg-accent", className)}>{icon}</button>
    {at && <div ref={panel} role="menu" style={{ left: at.left, width, maxHeight: at.maxHeight, ...(at.top < 0 ? { bottom: -at.top } : { top: at.top }) }}
      className="fixed z-50 overflow-y-auto rounded-xl border border-border-strong bg-popover p-1.5 text-sm shadow-xl">{children(() => setAt(null))}</div>}
  </>;
}

export function MenuItem({ children, onClick, disabled, danger, checked }: { children: ReactNode; onClick: () => void; disabled?: boolean; danger?: boolean; checked?: boolean }) {
  return <button type="button" role={checked === undefined ? "menuitem" : "menuitemradio"} aria-checked={checked} disabled={disabled} onClick={onClick}
    className={cn("flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13px] hover:bg-accent disabled:opacity-40", danger && "text-danger-text", checked && "bg-brand-soft font-semibold text-brand-text")}>{children}</button>;
}
