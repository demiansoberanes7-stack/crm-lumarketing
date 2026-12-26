"use client";

import { useEffect, useRef } from "react";

/** Safari usa el borde para volver a la página anterior: ese gesto no se toca. */
const EDGE_PX = 24;
const START_PX = 10;
/** Un movimiento rápido abre aunque sea corto (px por ms). */
const FLICK = 0.4;
const BUSY = 'input, textarea, select, canvas, [contenteditable="true"], [role="dialog"], [data-swipe-row], [data-no-swipe], .touch-none, .leaflet-container';

/** ¿Hay algo aquí que todavía se puede desplazar hacia la izquierda? */
export function scrollsSideways(target: Element | null, stop: Element | null): boolean {
  for (let node = target; node && node !== stop; node = node.parentElement) {
    if (node.scrollLeft > 0 && node.scrollWidth > node.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(node).overflowX)) return true;
  }
  return false;
}

/** ¿Al soltar queda abierto? Cuenta la distancia o el impulso. */
export function settlesOpen(travel: number, width: number, speed: number, wasOpen: boolean): boolean {
  if (Math.abs(speed) > FLICK) return speed > 0;
  return wasOpen ? travel > -width * 0.3 : travel > width * 0.3;
}

/**
 * En el teléfono, deslizar a la derecha saca el menú y a la izquierda lo guarda.
 * El menú sigue al dedo; al soltar, el estado de React termina el movimiento.
 */
export function useSwipeMenu(open: boolean, setOpen: (open: boolean) => void, menuId: string): void {
  const latest = useRef({ open, setOpen });
  latest.current = { open, setOpen };
  useEffect(() => {
    let drag: { x: number; y: number; at: number; width: number; on: boolean } | null = null;
    const menu = () => document.getElementById(menuId);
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
      if (!touch || event.touches.length > 1 || !node || !target || window.matchMedia("(min-width: 1024px)").matches) return;
      if (touch.clientX < EDGE_PX || (window.visualViewport?.scale ?? 1) > 1.01) return;
      if (!latest.current.open && (target.closest(BUSY) || document.querySelector('[role="dialog"][aria-modal="true"]') || scrollsSideways(target, document.body))) return;
      drag = { x: touch.clientX, y: touch.clientY, at: event.timeStamp, width: node.offsetWidth, on: false };
    };
    const move = (event: TouchEvent) => {
      const touch = event.touches[0];
      const node = menu();
      if (!drag || !touch || !node) return;
      const dx = touch.clientX - drag.x;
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
      node.style.transform = `translateX(${Math.min(0, Math.max(-drag.width, (isOpen ? 0 : -drag.width) + dx))}px)`;
    };
    const end = (event: TouchEvent) => {
      const touch = event.changedTouches[0];
      if (!drag?.on || !touch) { drag = null; return; }
      const dx = touch.clientX - drag.x;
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
  }, [menuId]);
}
