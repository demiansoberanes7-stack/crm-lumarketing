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
const START_PX = 8;
const TRAVEL_PX = 45;
/** Un movimiento corto y rápido también cuenta (px por milisegundo). */
const FLICK_SPEED = 0.3;
const FLICK_PX = 20;
/** Cuánto sigue el contenido al dedo. */
const FOLLOW = 0.7;
const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";

export const changesTab = (dx: number, speed: number): boolean =>
  Math.abs(dx) >= TRAVEL_PX ? speed * Math.sign(dx) > -FLICK_SPEED : Math.abs(dx) >= FLICK_PX && speed * Math.sign(dx) > FLICK_SPEED;

/** Lo que cambia al pasar de pestaña: lo que sigue a la tira, sin la tira ni el encabezado. */
function panelsOf(tab: HTMLElement): HTMLElement[] {
  const strip = tab.closest<HTMLElement>(STRIP);
  const main = tab.closest<HTMLElement>("main");
  if (!strip || !main) return [];
  for (let node: HTMLElement = strip; node !== main && node.parentElement; node = node.parentElement) {
    const after: HTMLElement[] = [];
    for (let next = node.nextElementSibling; next; next = next.nextElementSibling) if (next instanceof HTMLElement && next.offsetHeight > 0) after.push(next);
    if (after.length > 0) return after.some((item) => item.offsetHeight > 80) ? after : [];
  }
  return [];
}
/** Mover un bloque descoloca los botones fijos que lleva dentro: esos no se mueven. */
const movable = (panel: HTMLElement) => !panel.matches(".fixed") && !panel.querySelector(".fixed");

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

/** En el teléfono, deslizar la pantalla de lado cambia de pestaña; el contenido acompaña al dedo. */
export function useSwipeTabs(): void {
  useEffect(() => {
    let drag: { target: Element; x: number; y: number; on: boolean; tab: HTMLElement | null; step: 1 | -1; panels: HTMLElement[]; lastX: number; lastAt: number; speed: number } | null = null;
    const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    /** Suelta el contenido donde está y lo regresa a su lugar. */
    const settle = (panels: HTMLElement[], from: number) => {
      for (const panel of panels) {
        panel.style.transform = "";
        panel.style.opacity = "";
        if (from) panel.animate([{ transform: `translateX(${from}px)` }, { transform: "none" }], { duration: 260, easing: EASE });
      }
    };
    const drop = () => {
      if (drag?.on) settle(drag.panels, (drag.lastX - drag.x) * FOLLOW);
      drag = null;
    };
    const start = (event: TouchEvent) => {
      drop();
      const touch = event.touches[0];
      const target = event.target instanceof Element ? event.target : null;
      if (!touch || !target || event.touches.length > 1 || window.matchMedia("(min-width: 1024px)").matches) return;
      if (touch.clientX < EDGE_PX || touch.clientX > window.innerWidth - EDGE_PX || (window.visualViewport?.scale ?? 1) > 1.01) return;
      if (!target.closest("main") || target.closest(BUSY) || document.querySelector('[role="dialog"][aria-modal="true"]') || window.getSelection()?.isCollapsed === false) return;
      drag = { target, x: touch.clientX, y: touch.clientY, on: false, tab: null, step: 1, panels: [], lastX: touch.clientX, lastAt: event.timeStamp, speed: 0 };
    };
    const move = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (!drag || !touch) return;
      if (event.touches.length > 1) { drop(); return; }
      const dx = touch.clientX - drag.x;
      if (!drag.on) {
        const dy = Math.abs(touch.clientY - drag.y);
        if (dy > START_PX && dy >= Math.abs(dx)) { drag = null; return; }
        if (Math.abs(dx) < START_PX) return;
        // Lo que ese mismo gesto ya mueve (una tabla, un renglón que se abre) manda.
        const moves = scrollsSideways(drag.target, document.body, dx > 0 ? "left" : "right") || (dx < 0 && drag.target.closest("[data-swipe-open]"));
        const tab = Math.abs(dx) < dy * 1.2 || moves ? null : tabBeside(dx < 0 ? 1 : -1);
        if (!tab) { drag = null; return; }
        drag.on = true;
        drag.tab = tab;
        drag.step = dx < 0 ? 1 : -1;
        drag.panels = still() ? [] : panelsOf(tab).filter(movable);
      }
      // Ya va de lado: la página no debe subir ni bajar con el mismo dedo.
      if (event.cancelable) event.preventDefault();
      const elapsed = event.timeStamp - drag.lastAt;
      if (elapsed > 0) drag.speed = drag.speed * 0.4 + ((touch.clientX - drag.lastX) / elapsed) * 0.6;
      drag.lastX = touch.clientX;
      drag.lastAt = event.timeStamp;
      // De regreso al punto de salida no se asoma nada del otro lado.
      const forward = drag.step === 1 ? Math.min(dx, 0) : Math.max(dx, 0);
      for (const panel of drag.panels) {
        panel.style.transform = `translateX(${forward * FOLLOW}px)`;
        panel.style.opacity = String(1 - Math.min(Math.abs(forward) / window.innerWidth, 1) * 0.5);
      }
    };
    const end = (event: TouchEvent) => {
      const done = drag;
      const touch = event.changedTouches[0];
      drag = null;
      if (!done?.on || !done.tab || !touch) return;
      const dx = touch.clientX - done.x;
      const { step } = done;
      const speed = event.timeStamp - done.lastAt > 100 ? 0 : done.speed;
      if (dx * step >= 0 || !changesTab(dx, speed)) { settle(done.panels, dx * step < 0 ? dx * FOLLOW : 0); return; }
      settle(done.panels, 0);
      done.tab.click();
      done.tab.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
      // Un enlace carga otra página: ahí no hay contenido nuevo que acercar todavía.
      if (still() || done.tab.matches("a")) return;
      for (const panel of panelsOf(done.tab).filter(movable)) {
        panel.animate([{ transform: `translateX(${step * 56}px)`, opacity: 0.35 }, { transform: "none", opacity: 1 }], { duration: 280, easing: EASE });
      }
    };
    document.addEventListener("touchstart", start, { passive: true });
    document.addEventListener("touchmove", move, { passive: false });
    document.addEventListener("touchend", end, { passive: true });
    document.addEventListener("touchcancel", drop, { passive: true });
    return () => {
      document.removeEventListener("touchstart", start);
      document.removeEventListener("touchmove", move);
      document.removeEventListener("touchend", end);
      document.removeEventListener("touchcancel", drop);
    };
  }, []);
}
