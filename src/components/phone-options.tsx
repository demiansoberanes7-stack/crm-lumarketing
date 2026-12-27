"use client";

import { useEffect, useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * En el teléfono cada módulo enseña su nombre, su buscador y su botón de
 * agregar. Lo demás (filtros, otros botones, contadores) se marca con `data-phone-extra` y aparece al tocar este
 * botón; en pantallas grandes siempre está a la vista. El estado vive en
 * `<html>` porque lo marcado no siempre está dentro de la cabecera, y las
 * reglas están en `globals.css` para que nada parpadee al cargar.
 *
 * `data-phone-extra="close"` además vuelve a guardar todo al tocar uno de sus
 * botones: quien abre un formulario no quiere volver a una pantalla llena.
 */
export function PhoneOptions({ active = false, inSearch = false, className }: {
  active?: boolean;
  /** Junto al buscador: ocupa el lugar del de la cabecera (reglas en `globals.css`). */
  inSearch?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const root = document.documentElement;
    root.dataset.phoneOptions = "open";
    const onClick = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest("button, a")?.closest('[data-phone-extra="close"]')) setOpen(false);
    };
    document.addEventListener("click", onClick);
    return () => {
      document.removeEventListener("click", onClick);
      delete root.dataset.phoneOptions;
    };
  }, [open]);

  return (
    <button
      type="button"
      data-phone-toggle={inSearch ? "search" : active ? "active" : ""}
      aria-expanded={open}
      aria-label={active ? "Opciones, hay un filtro puesto" : "Opciones"}
      onClick={() => setOpen((current) => !current)}
      className={cn("relative h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-border-strong text-text-2 aria-expanded:bg-accent aria-expanded:text-foreground", className)}
    >
      <SlidersHorizontal className="h-[18px] w-[18px]" strokeWidth={1.8} aria-hidden />
      {active || inSearch ? <span data-toggle-dot={inSearch ? "" : undefined} className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-brand ring-2 ring-background" aria-hidden /> : null}
    </button>
  );
}
