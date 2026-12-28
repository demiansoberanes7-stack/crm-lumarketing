"use client";

import { useEffect } from "react";
import { scrollsSideways } from "@/lib/use-swipe-menu";

const STRIP = '[role="tablist"], [data-swipe-tabs]';
const TAB = '[role="tab"], [aria-pressed], a[data-settings-tab]';
const ACTIVE = '[aria-selected="true"], [aria-pressed="true"], [aria-current="page"]';
/** Los campos sí se cruzan: están por toda la pantalla de Ajustes. Solo se respeta donde se escribe. */
const BUSY = 'input[type="range"], :focus, audio, video, canvas, [contenteditable="true"], [role="dialog"], [data-swipe-row], [data-no-swipe], .touch-none, .leaflet-container';
/** Safari usa el borde para volver a la página anterior. */
const EDGE_PX = 24;
const START_PX = 10;
const TRAVEL_PX = 60;

/** Pestaña a la que se pasa: `1` la siguiente, `-1` la anterior. `null` si ya no hay. */
export function neighborTab(count: number, active: number, step: 1 | -1): number | null {
  const next = active + step;
  return active < 0 || next < 0 || next >= count ? null : next;
}

/**
 * El botón vecino en las pestañas de la pantalla. Si hay pestañas dentro de
 * otras manda la de adentro; al llegar a su orilla sigue la de afuera, y en
 * Ajustes, el apartado de junto (`data-swipe-beyond`).
 */
export function tabBeside(step: 1 | -1): HTMLElement | null {
  const strips = [...document.querySelectorAll<HTMLElement>(STRIP)]
    // En el teléfono las etapas del Pipeline pueden estar guardadas en «Opciones».
    .filter((node) => node.closest("main") && (node.offsetParent || node.matches("[data-phone-extra]")) && !node.closest('[data-no-swipe], [role="dialog"]'));
  for (const strip of strips.reverse()) {
    const tabs = [...strip.querySelectorAll<HTMLElement>(TAB)].filter((tab) => !tab.matches(":disabled"));
    const next = neighborTab(tabs.length, tabs.findIndex((tab) => tab.matches(ACTIVE)), step);
    if (next !== null) return tabs[next]!;
  }
  return document.querySelector<HTMLElement>(`main [data-swipe-beyond="${step}"]`);
}

/** ¿Deslizar aquí a la derecha regresa de pestaña? Entonces no abre el menú. */
export const returnsToTab = (target: Element): boolean => Boolean(target.closest("main")) && tabBeside(-1) !== null;

/** En el teléfono, deslizar la pantalla de lado cambia de pestaña. */
export function useSwipeTabs(): void {
  useEffect(() => {
    let drag: { target: Element; x: number; y: number; on: boolean } | null = null;
    const start = (event: TouchEvent) => {
      drag = null;
      const touch = event.touches[0];
      const target = event.target instanceof Element ? event.target : null;
      if (!touch || !target || event.touches.length > 1 || window.matchMedia("(min-width: 1024px)").matches) return;
      if (touch.clientX < EDGE_PX || touch.clientX > window.innerWidth - EDGE_PX || (window.visualViewport?.scale ?? 1) > 1.01) return;
      if (!target.closest("main") || target.closest(BUSY) || document.querySelector('[role="dialog"][aria-modal="true"]') || window.getSelection()?.isCollapsed === false) return;
      drag = { target, x: touch.clientX, y: touch.clientY, on: false };
    };
    const move = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (!drag || !touch || drag.on) return;
      if (event.touches.length > 1) { drag = null; return; }
      const dx = touch.clientX - drag.x;
      const dy = Math.abs(touch.clientY - drag.y);
      if (dy > START_PX && dy >= Math.abs(dx)) { drag = null; return; }
      if (Math.abs(dx) < START_PX) return;
      // Lo que ese mismo gesto ya mueve (una tabla, un renglón que se abre) manda.
      const moves = scrollsSideways(drag.target, document.body, dx > 0 ? "left" : "right") || (dx < 0 && drag.target.closest("[data-swipe-open]"));
      if (Math.abs(dx) < dy * 1.5 || moves) { drag = null; return; }
      drag.on = true;
    };
    const end = (event: TouchEvent) => {
      const touch = event.changedTouches[0];
      const dx = drag?.on && touch ? touch.clientX - drag.x : 0;
      drag = null;
      if (Math.abs(dx) < TRAVEL_PX) return;
      const tab = tabBeside(dx < 0 ? 1 : -1);
      if (!tab) return;
      tab.click();
      tab.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
    };
    const cancel = () => { drag = null; };
    document.addEventListener("touchstart", start, { passive: true });
    document.addEventListener("touchmove", move, { passive: true });
    document.addEventListener("touchend", end, { passive: true });
    document.addEventListener("touchcancel", cancel, { passive: true });
    return () => {
      document.removeEventListener("touchstart", start);
      document.removeEventListener("touchmove", move);
      document.removeEventListener("touchend", end);
      document.removeEventListener("touchcancel", cancel);
    };
  }, []);
}
