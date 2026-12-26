"use client";

import { useEffect } from "react";

const DIALOG = '[aria-modal="true"]';
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function topDialog(): HTMLElement | null {
  const open = [...document.querySelectorAll<HTMLElement>(DIALOG)].filter((el) => el.getClientRects().length > 0);
  return open.at(-1) ?? null;
}

/**
 * Teclado dentro de las ventanas, para todas a la vez.
 *
 * Cada módulo arma su propia ventana con `role="dialog" aria-modal="true"`. Ese
 * atributo promete que lo de atrás no se alcanza, pero el navegador no lo
 * cumple solo: el tabulador se iba a la pantalla tapada y, al cerrar, el foco
 * volvía al principio. Aquí se cumple una vez en lugar de repetirlo en 37.
 */
export function DialogFocus() {
  useEffect(() => {
    /** Ventana abierta → control que la abrió. */
    const openers = new Map<HTMLElement, HTMLElement | null>();
    let lastOutside: HTMLElement | null = null;

    const onFocusIn = (event: FocusEvent) => {
      const target = event.target as HTMLElement;
      if (!target.closest(DIALOG)) lastOutside = target;
    };

    const sync = () => {
      for (const [dialog, opener] of openers) {
        if (dialog.isConnected) continue;
        openers.delete(dialog);
        const lost = !document.activeElement || document.activeElement === document.body;
        if (lost && !topDialog() && opener?.isConnected) opener.focus({ preventScroll: true });
      }
      const dialog = topDialog();
      if (!dialog || openers.has(dialog)) return;
      openers.set(dialog, lastOutside);
      if (dialog.contains(document.activeElement)) return;
      // La ventana y no su primer campo: en el teléfono abriría el teclado.
      if (!dialog.hasAttribute("tabindex")) dialog.tabIndex = -1;
      dialog.style.outline = "none";
      dialog.focus({ preventScroll: true });
    };

    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      const dialog = topDialog();
      if (!dialog) return;
      const stops = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.getClientRects().length > 0);
      const first = stops[0];
      const last = stops.at(-1);
      if (!first || !last) return;
      const active = document.activeElement;
      if (!dialog.contains(active)) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && (active === first || active === dialog)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    const observer = new MutationObserver(sync);
    observer.observe(document.body, { childList: true, subtree: true });
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("keydown", onKey);
    return () => {
      observer.disconnect();
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  return null;
}
