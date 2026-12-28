"use client";

import { useEffect, useRef } from "react";

/** Safari usa el borde para volver a la página anterior: ese gesto no se toca. */
const EDGE_PX = 24;
const START_PX = 10;
/** Un movimiento rápido abre aunque sea corto (px por ms). */
const FLICK = 0.4;
const FIELDS = "input, textarea, select, audio, video";
const BUSY = 'input, textarea, select, audio, video, canvas, [contenteditable="true"], [role="dialog"], [data-swipe-row], [data-no-swipe], .touch-none, .leaflet-container';

/** De qué lado de la pantalla sale el cajón. */
type Side = "left" | "right";

/** ¿Hay algo aquí que ese mismo gesto todavía puede desplazar? */
export function scrollsSideways(target: Element | null, stop: Element | null, side: Side = "left"): boolean {
  for (let node = target; node && node !== stop; node = node.parentElement) {
    const room = side === "left" ? node.scrollLeft : node.scrollWidth - node.clientWidth - node.scrollLeft;
    if (room > 1 && node.scrollWidth > node.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(node).overflowX)) return true;
  }
  return false;
}

/** ¿Al soltar queda abierto? Cuenta la distancia o el impulso. */
export function settlesOpen(travel: number, width: number, speed: number, wasOpen: boolean): boolean {
  if (Math.abs(speed) > FLICK) return speed > 0;
  return wasOpen ? travel > -width * 0.3 : travel > width * 0.3;
}

/** Otra ventana encima, o texto seleccionado: el dedo está en otra cosa. */
function occupied(own: Element | null): boolean {
  const covered = [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')].some((dialog) => dialog !== own && !dialog.contains(own));
  return covered || window.getSelection()?.isCollapsed === false;
}

/** En el teléfono, deslizar a la derecha saca el menú y a la izquierda lo guarda. */
export function useSwipeMenu(open: boolean, setOpen: (open: boolean) => void, menuId: string, taken?: (target: Element) => boolean): void {
  useSwipeDrawer({ open, setOpen, side: "left", drawer: () => document.getElementById(menuId), taken });
}

/**
 * Cajón que sigue al dedo; al soltar, el estado de React termina el movimiento.
 * El izquierdo sale deslizando a la derecha y el derecho, a la izquierda.
 */
export function useSwipeDrawer(options: {
  open: boolean;
  setOpen: (open: boolean) => void;
  side: Side;
  drawer: () => HTMLElement | null;
  /** Dónde debe empezar el gesto que lo abre. Sin esto, en cualquier parte. */
  area?: string;
  /** Desde este ancho el cajón es una columna fija y no se desliza. */
  fixedFrom?: number;
  disabled?: boolean;
  /** Ahí ese gesto ya hace otra cosa, como volver a la pestaña anterior. */
  taken?: (target: Element) => boolean;
}): void {
  const latest = useRef(options);
  latest.current = options;
  const { side } = options;
  useEffect(() => {
    // Con el signo, los dos lados se calculan igual: positivo es abrir.
    const sign = side === "left" ? 1 : -1;
    let drag: { x: number; y: number; at: number; width: number; on: boolean } | null = null;
    const menu = () => latest.current.drawer();
    const release = () => {
      const node = menu();
      if (node) { node.style.transform = ""; node.style.transition = ""; node.style.visibility = ""; }
      drag = null;
    };
    const start = (event: TouchEvent) => {
      if (drag?.on) release();
      drag = null;
      const touch = event.touches[0];
      const target = event.target instanceof Element ? event.target : null;
      const node = menu();
      if (!touch || event.touches.length > 1 || !node || !target || latest.current.disabled || window.matchMedia(`(min-width: ${latest.current.fixedFrom ?? 1024}px)`).matches) return;
      if (touch.clientX < EDGE_PX || (window.visualViewport?.scale ?? 1) > 1.01) return;
      const { open: isOpen, area } = latest.current;
      if (occupied(node) || target.closest(isOpen ? FIELDS : BUSY)) return;
      if (!isOpen && (latest.current.taken?.(target) || (area && !target.closest(area)) || scrollsSideways(target, document.body, side))) return;
      drag = { x: touch.clientX, y: touch.clientY, at: event.timeStamp, width: node.offsetWidth, on: false };
    };
    const move = (event: TouchEvent) => {
      const touch = event.touches[0];
      const node = menu();
      if (!drag || !touch || !node) return;
      const dx = (touch.clientX - drag.x) * sign;
      const { open: isOpen } = latest.current;
      if (!drag.on) {
        const dy = Math.abs(touch.clientY - drag.y);
        if (dy > START_PX && dy >= Math.abs(dx)) { drag = null; return; }
        if (Math.abs(dx) < START_PX) return;
        if (Math.abs(dx) < dy * 1.5 || (isOpen ? dx > 0 : dx < 0)) { drag = null; return; }
        drag.on = true;
        node.style.transition = "none";
        node.style.visibility = "visible";
      }
      node.style.transform = `translateX(${sign * Math.min(0, Math.max(-drag.width, (isOpen ? 0 : -drag.width) + dx))}px)`;
    };
    const end = (event: TouchEvent) => {
      const touch = event.changedTouches[0];
      if (!drag?.on || !touch) { drag = null; return; }
      const dx = (touch.clientX - drag.x) * sign;
      const next = settlesOpen(dx, drag.width, dx / Math.max(1, event.timeStamp - drag.at), latest.current.open);
      release();
      latest.current.setOpen(next);
    };
    document.addEventListener("touchstart", start, { passive: true });
    document.addEventListener("touchmove", move, { passive: true });
    document.addEventListener("touchend", end, { passive: true });
    document.addEventListener("touchcancel", release, { passive: true });
    return () => {
      release();
      document.removeEventListener("touchstart", start);
      document.removeEventListener("touchmove", move);
      document.removeEventListener("touchend", end);
      document.removeEventListener("touchcancel", release);
    };
  }, [side]);
}
