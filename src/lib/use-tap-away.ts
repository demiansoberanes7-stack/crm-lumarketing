"use client";

import { useEffect, useRef } from "react";

const CONTROL = 'button, a, input, select, textarea, label, summary, option, [role="button"], [role="dialog"], [role="menu"], [contenteditable="true"], [data-keep-filters]';
/** Más movimiento que esto es desplazar la pantalla, no tocarla. */
const TAP_PX = 10;

/** Lugar vacío: ni un control, ni algo que se toca o se arrastra, ni un texto que se está seleccionando. */
export function isBlankSpot(target: EventTarget | null): boolean {
  if (!(target instanceof Element) || target.closest(CONTROL)) return false;
  if (["pointer", "grab", "move"].includes(getComputedStyle(target).cursor)) return false;
  return !window.getSelection()?.toString();
}

/**
 * Con un filtro puesto, tocar cualquier lugar vacío lo quita y vuelve a mostrar
 * todo. Escucha `pointer` y no `click`: Safari en iPhone no avisa del `click`
 * sobre algo que no es un botón. Lo escrito en un buscador no se borra.
 */
export function useTapAway(active: boolean, reset: () => void, isOutside: (target: EventTarget | null) => boolean = isBlankSpot): void {
  const latest = useRef({ reset, isOutside });
  latest.current = { reset, isOutside };
  useEffect(() => {
    if (!active) return;
    let start: { x: number; y: number; ok: boolean } | null = null;
    const down = (event: PointerEvent) => {
      // Si hay algo abierto encima (un menú, el teclado), ese toque es para cerrarlo.
      const typing = document.activeElement?.matches("input:not([type=checkbox]):not([type=radio]), textarea") ?? false;
      const floating = document.querySelector('[role="dialog"], [role="menu"], [role="listbox"]') !== null;
      start = event.isPrimary && event.button === 0 ? { x: event.clientX, y: event.clientY, ok: !typing && !floating && latest.current.isOutside(event.target) } : null;
    };
    const up = (event: PointerEvent) => {
      const from = start;
      start = null;
      if (from?.ok && Math.hypot(event.clientX - from.x, event.clientY - from.y) < TAP_PX && !window.getSelection()?.toString()) latest.current.reset();
    };
    const cancel = () => { start = null; };
    document.addEventListener("pointerdown", down);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", cancel);
    return () => {
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", cancel);
    };
  }, [active]);
}
