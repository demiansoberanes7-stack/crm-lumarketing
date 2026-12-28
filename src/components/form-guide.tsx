"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { keyboardViewport } from "@/lib/keyboard-viewport";
import { focusSoftly, glideTo, stopGlide } from "@/lib/soft-focus";

/**
 * Llenar formularios en el teléfono, campo por campo.
 *
 * Al tocar un campo, el teclado se abre por encima y el campo se desplaza al centro
 * de lo que queda a la vista, hasta donde el formulario lo permite. NO se encoge:
 * Safari en iOS 26 descuenta del espacio útil su barra flotante de dirección y
 * ajustarse a esa medida dejaba un hueco vacío. Como el campo ya está a la vista
 * cuando sube el teclado, Safari tampoco arrastra la pantalla para enseñarlo.
 */

const PHONE = "(max-width: 767px)";
const TYPED =
  'input:not([type="hidden"]):not([type="file"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="color"]):not([type="date"]):not([type="time"]):not([type="datetime-local"]):not([type="month"]):not([type="button"]):not([type="submit"]), textarea';
const CHOICES = "[data-choice-field]";
const STOPS = `${TYPED}, input[type="date"], input[type="time"], input[type="datetime-local"], input[type="month"], select, ${CHOICES}`;
const SCOPE = ".sheet-overlay, [data-guided]";
/** Alto de la barra de guía más un respiro. */
const BAR = 56;
/** Entre un campo y el siguiente el foco pasa un instante por ningún lado. */
const EXIT_DELAY = 200;
/** Lo que tarda el teclado del iPhone en terminar de subir, con margen. */
const SETTLE_DELAY = 450;

/** Formulario al que pertenece un campo, o `null` si se escribe suelto (chat, buscadores). */
export function guideScope(element: Element | null): HTMLElement | null {
  if (!element?.matches(TYPED) || element.closest("[data-no-guide]")) return null;
  if (!window.matchMedia(PHONE).matches) return null;
  return element.closest<HTMLElement>(SCOPE);
}

function stopsIn(scope: HTMLElement): HTMLElement[] {
  return [...scope.querySelectorAll<HTMLElement>(STOPS)].filter(
    (element) =>
      element.getClientRects().length > 0 &&
      !element.matches(":disabled, [readonly]") &&
      // Plegados en «Más opciones»: tienen medidas, pero no se pueden enfocar.
      !element.closest("[data-no-guide], details:not([open])")
  );
}

function scrollerOf(element: HTMLElement): HTMLElement | null {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(parent).overflowY)) return parent;
  }
  return null;
}

function ownText(node: Element | null | undefined): string {
  for (const child of node?.childNodes ?? []) {
    const text = child.textContent?.trim();
    if (text && !(child instanceof HTMLSelectElement)) return text;
  }
  return "";
}

/** El nombre visible del campo; los formularios no lo asocian todos igual. */
function labelOf(field: HTMLElement): string {
  const labels = (field as HTMLInputElement).labels;
  return (
    ownText(labels?.[0]) ||
    ownText(field.parentElement?.querySelector("label, legend")) ||
    field.getAttribute("aria-label") ||
    field.getAttribute("placeholder") ||
    "Campo"
  );
}

/**
 * Dónde empieza lo que se desplaza. La barra va justo ahí: el título, la X y los
 * pasos del formulario se quedan siempre a la vista. En una página va hasta arriba.
 */
function startOf(scope: HTMLElement, scroller: HTMLElement | null): number {
  if (!scroller || !scope.matches(".sheet-overlay")) return 0;
  const head = scroller.querySelector(".sheet-head") ?? scroller;
  const box = head.getBoundingClientRect();
  return Math.max(0, Math.round(head === scroller ? box.top : box.bottom));
}

/** El campo junto con su etiqueta, para que las dos queden a la vista. */
function blockOf(field: HTMLElement): HTMLElement {
  const block = field.closest("label") ?? field.parentElement;
  return block && block.offsetHeight <= field.offsetHeight + 90 ? block : field;
}

type Guide = { index: number; total: number; label: string };

export function FormGuide() {
  const [guide, setGuide] = useState<Guide | null>(null);
  const [barTop, setBarTop] = useState(0);
  const session = useRef<{ scope: HTMLElement; scroller: HTMLElement | null; field: HTMLElement } | null>(null);
  const exitTimer = useRef<number | undefined>(undefined);
  const settleTimer = useRef<number | undefined>(undefined);
  /** El foco lo mueve la barra, no un dedo sobre el formulario. */
  const stepping = useRef(false);
  /** Alto libre arriba del teclado; se recuerda para acomodar ANTES de que suba. */
  const freeHeight = useRef<number | null>(null);

  /** Pone el campo al centro. Con `onlyIfHidden` respeta a quien ya acomodó la pantalla. */
  const reveal = useCallback((onlyIfHidden = false) => {
    const active = session.current;
    if (!active?.scroller) return;
    let start = startOf(active.scope, active.scroller);
    setBarTop(start);
    const view = window.visualViewport;
    const shift = view?.offsetTop ?? 0;
    const typed = active.field.matches(TYPED);
    const foot = active.scope.querySelector(".sheet-foot, .form-dialog-footer")?.getBoundingClientRect().top ?? window.innerHeight;
    const bottom = Math.min(foot, shift + (typed ? (freeHeight.current ?? window.innerHeight / 2) : window.innerHeight)) - 12;
    const block = blockOf(active.field);
    const topOf = () => Math.max(shift, start, active.scroller!.getBoundingClientRect().top - BAR) + BAR;
    let top = topOf();
    let box = block.getBoundingClientRect();
    if (onlyIfHidden && box.top >= top && box.bottom <= bottom) return;
    // Espacio para subir también el último campo por encima del teclado. En una
    // ventana corta la hace crecer, así que solo se agrega cuando hace falta.
    if (box.bottom > bottom && active.scroller.dataset.guideRoom === undefined) {
      active.scroller.dataset.guideRoom = active.scroller.querySelector(".sheet-foot") ? "foot" : "end";
      box = block.getBoundingClientRect();
      start = startOf(active.scope, active.scroller);
      setBarTop(start);
      top = topOf();
    }
    // El primer campo quedaría bajo la barra y ya no hay más arriba a dónde deslizar.
    if (start > 0 && active.scroller.dataset.guideTop === undefined && active.scroller.scrollTop + box.top < top) {
      const before = box.top;
      active.scroller.dataset.guideTop = "";
      active.scroller.scrollTop += block.getBoundingClientRect().top - before;
      box = block.getBoundingClientRect();
    }
    const spare = bottom - top - box.height;
    glideTo(active.scroller, active.scroller.scrollTop + box.top - top - Math.max(0, spare / 2));
  }, []);

  const exit = useCallback(() => {
    window.clearTimeout(exitTimer.current);
    window.clearTimeout(settleTimer.current);
    const active = session.current;
    if (!active) return;
    session.current = null;
    // Al quitar el espacio extra, el campo se queda donde estaba.
    const before = active.field.getBoundingClientRect().top;
    delete active.scope.dataset.filling;
    if (active.scroller) {
      stopGlide(active.scroller);
      delete active.scroller.dataset.guideRoom;
      delete active.scroller.dataset.guideTop;
      active.scroller.scrollTop += active.field.getBoundingClientRect().top - before;
    }
    setGuide(null);
  }, []);

  const show = useCallback((field: HTMLElement) => {
    const active = session.current;
    if (!active) return;
    active.field = field;
    const stops = stopsIn(active.scope);
    const index = stops.indexOf(field);
    if (field.matches("input")) (field as HTMLInputElement).enterKeyHint = index === stops.length - 1 ? "done" : "next";
    setGuide({ index, total: stops.length, label: labelOf(field) });
    // Un botón de opción no se mueve bajo el dedo: el toque caería en otro lado.
    if (field.matches(TYPED) || stepping.current) reveal();
    // Lo que carga o crece después (una lista, el teclado) puede esconderlo otra vez.
    window.clearTimeout(settleTimer.current);
    settleTimer.current = window.setTimeout(() => reveal(true), SETTLE_DELAY);
  }, [reveal]);

  const go = useCallback((step: number) => {
    const active = session.current;
    if (!active) return;
    const stops = stopsIn(active.scope);
    const target = stops[stops.indexOf(active.field) + step];
    if (!target) {
      (document.activeElement as HTMLElement | null)?.blur();
      exit();
      return;
    }
    const focusable = target.matches(CHOICES)
      ? (target.querySelector<HTMLElement>('[aria-pressed="true"]') ?? target.querySelector<HTMLElement>("button"))
      : target;
    stepping.current = true;
    if (focusable) focusSoftly(focusable);
    stepping.current = false;
  }, [exit]);

  useEffect(() => {
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target as HTMLElement;
      const active = session.current;
      const stop = target.closest<HTMLElement>(CHOICES) ?? target;
      if (active?.scope.contains(stop) && stopsIn(active.scope).includes(stop)) {
        window.clearTimeout(exitTimer.current);
        show(stop);
        return;
      }
      const scope = guideScope(target);
      if (!scope) return;
      exit();
      const scroller = scrollerOf(target);
      const before = target.getBoundingClientRect().top;
      scope.dataset.filling = "true";
      // Al quitar el título y el menú, el campo no brinca: se compensa y luego se desliza.
      if (scroller) scroller.scrollTop += target.getBoundingClientRect().top - before;
      session.current = { scope, scroller, field: target };
      show(target);
    };
    /** Último toque o Enter: si lo hubo, quien salió del campo lo hizo a propósito. */
    let handled = 0;
    const onHandled = () => { handled = performance.now(); };
    const onFocusOut = (event: FocusEvent) => {
      const leaving = session.current;
      if (!leaving) return;
      window.clearTimeout(exitTimer.current);
      // El ✓ del teclado cierra el campo sin tocar la página: se pasa al siguiente.
      const target = event.target as HTMLElement;
      const checked = !event.relatedTarget && target === leaving.field && target.isConnected && target.matches(TYPED)
        && document.visibilityState === "visible" && document.hasFocus() && performance.now() - handled > 600;
      if (checked) {
        const stops = stopsIn(leaving.scope);
        const next = stops.slice(stops.indexOf(target) + 1).find((stop) => stop.matches(TYPED));
        if (next) { stepping.current = true; focusSoftly(next); stepping.current = false; if (document.activeElement === next) return; }
      }
      exitTimer.current = window.setTimeout(() => {
        const focused = document.activeElement;
        const active = session.current;
        if (!active) return;
        const stop = focused?.closest<HTMLElement>(CHOICES) ?? (focused as HTMLElement | null);
        if (!stop || !active.scope.contains(stop) || !stopsIn(active.scope).includes(stop)) exit();
      }, EXIT_DELAY);
    };
    // «Siguiente» del teclado. Si el campo ya usa Enter para lo suyo, se respeta.
    const onKeyDown = (event: KeyboardEvent) => {
      if (["Enter", "Escape", "Tab"].includes(event.key)) onHandled();
      if (event.key !== "Enter" || event.defaultPrevented || event.isComposing || !session.current) return;
      if (!(event.target instanceof HTMLInputElement)) return;
      event.preventDefault();
      go(1);
    };
    const onViewport = () => {
      const view = keyboardViewport();
      if (!view) return;
      freeHeight.current = view.height;
      reveal();
    };
    // Escribir en un campo que quedó fuera de la vista lo trae de regreso.
    const onInput = () => reveal(true);
    // Guardar o cerrar quita el formulario sin avisar que perdió el foco.
    const removed = new MutationObserver(() => {
      const active = session.current;
      if (active && !(active.scope.isConnected && active.field.isConnected)) exit();
    });
    removed.observe(document.body, { childList: true, subtree: true });
    document.addEventListener("input", onInput);
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onHandled, true);
    document.addEventListener("touchend", onHandled, true);
    window.visualViewport?.addEventListener("resize", onViewport);
    return () => {
      removed.disconnect();
      window.clearTimeout(exitTimer.current);
      window.clearTimeout(settleTimer.current);
      document.removeEventListener("input", onInput);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onHandled, true);
      document.removeEventListener("touchend", onHandled, true);
      window.visualViewport?.removeEventListener("resize", onViewport);
    };
  }, [exit, go, reveal, show]);

  if (!guide) return null;
  const last = guide.index === guide.total - 1;
  const arrow = "flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-text-2 disabled:opacity-30";

  return (
    <div
      role="toolbar"
      aria-label="Avance del formulario"
      data-form-guide
      // Sin esto, tocar la barra quitaría el foco del campo y cerraría el teclado.
      onPointerDown={(event) => event.preventDefault()}
      onMouseDown={(event) => event.preventDefault()}
      style={{ top: barTop }}
      className="fixed inset-x-0 z-[100] flex animate-in fade-in duration-200 h-12 items-center gap-1 border-b bg-background px-1 md:hidden"
    >
      <button type="button" aria-label="Campo anterior" disabled={guide.index <= 0} onClick={() => go(-1)} className={arrow}>
        <ChevronUp className="h-5 w-5" strokeWidth={1.8} />
      </button>
      <button type="button" aria-label="Campo siguiente" disabled={last} onClick={() => go(1)} className={arrow}>
        <ChevronDown className="h-5 w-5" strokeWidth={1.8} />
      </button>
      <p className="min-w-0 flex-1 px-1 leading-tight">
        <span className="block truncate text-sm font-semibold">{guide.label}</span>
        <span className="block text-[11px] tabular-nums text-text-3">{guide.index + 1} de {guide.total}</span>
      </p>
      <button
        type="button"
        onClick={() => { (document.activeElement as HTMLElement | null)?.blur(); exit(); }}
        className="h-11 shrink-0 px-3 text-sm font-semibold text-brand"
      >
        Listo
      </button>
      <span aria-hidden className="absolute bottom-0 left-0 h-0.5 bg-brand transition-[width]" style={{ width: `${((guide.index + 1) / guide.total) * 100}%` }} />
    </div>
  );
}
