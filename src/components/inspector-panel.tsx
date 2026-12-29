"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { glideTo } from "@/lib/soft-focus";
import { useSwipeDrawer } from "@/lib/use-swipe-menu";

const WRITING = 'input:not([type="checkbox"]):not([type="radio"]):not([type="file"]), textarea, [contenteditable="true"]';
/** Entre un dato y el siguiente el foco pasa un instante por ningún lado. */
const EXIT_DELAY = 250;

/**
 * Panel lateral de una ficha. En el teléfono, mientras se escribe, se quitan los
 * botones de abajo (`panel-actions`) y el campo queda a la vista sobre el teclado.
 */
export function InspectorPanel({
  open,
  onClose,
  title,
  children,
  className = "",
  swipeToClose = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  className?: string;
  /** Deslizar a la derecha la cierra. Apagarlo mientras haya algo sin guardar. */
  swipeToClose?: boolean;
}) {
  const panelRef = useRef<HTMLElement>(null);
  const closeRef = useRef(onClose);
  const [writing, setWriting] = useState(false);
  useEffect(() => { closeRef.current = onClose; });
  useSwipeDrawer({
    open,
    setOpen: (next) => { if (!next) onClose(); },
    side: "right",
    drawer: () => panelRef.current,
    disabled: !open || !swipeToClose || writing,
  });

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    // Se consulta cada vez: al editar un dato en la ficha, los campos cambian.
    const reachable = () => panel?.querySelectorAll<HTMLElement>(
      "button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex='-1'])"
    );
    (reachable()?.[0] ?? panel)?.focus();

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeRef.current();
        return;
      }
      const focusables = reachable();
      if (event.key !== "Tab" || !panel || !focusables?.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      previous?.focus?.();
    };
    // Solo al abrir y cerrar: con `onClose` aquí, cada repintado de la lista
    // devolvía el foco al primer botón y cortaba lo que se estaba escribiendo.
  }, [open]);

  useEffect(() => {
    const panel = panelRef.current;
    if (!open || !panel) return;
    let exit: number | undefined;
    const enter = (event: FocusEvent) => {
      window.clearTimeout(exit);
      const field = event.target instanceof Element && event.target.matches(WRITING);
      if (field) { setWriting(true); requestAnimationFrame(reveal); }
      else exit = window.setTimeout(() => setWriting(false), EXIT_DELAY);
    };
    const leave = () => {
      window.clearTimeout(exit);
      exit = window.setTimeout(() => setWriting(false), EXIT_DELAY);
    };
    // Antes de que suba el teclado y otra vez cuando ya encogió la pantalla.
    const reveal = () => {
      const field = document.activeElement;
      if (!field || !panel.contains(field) || !field.matches(WRITING) || !window.matchMedia("(max-width: 767px)").matches) return;
      const block = (field.closest("[data-inline-field]") ?? field).getBoundingClientRect();
      let scroller = field.parentElement;
      while (scroller && scroller !== panel && !/auto|scroll/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
      // En el tercio de arriba: el teclado tapa casi la mitad de abajo.
      const place = window.innerHeight * 0.3;
      if (scroller && Math.abs(block.top - place) > window.innerHeight * 0.12) glideTo(scroller, scroller.scrollTop + block.top - place);
    };
    const view = window.visualViewport;
    panel.addEventListener("focusin", enter);
    panel.addEventListener("focusout", leave);
    view?.addEventListener("resize", reveal);
    return () => {
      window.clearTimeout(exit);
      setWriting(false);
      panel.removeEventListener("focusin", enter);
      panel.removeEventListener("focusout", leave);
      view?.removeEventListener("resize", reveal);
    };
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[60] pointer-events-none">
      <button
        type="button"
        aria-label={`Cerrar ${title}`}
        className="pointer-events-auto absolute inset-0 cursor-default bg-black/20 backdrop-blur-[1px]"
        onClick={onClose}
      />
      <aside
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        data-writing={writing || undefined}
        className={`pointer-events-auto absolute inset-y-0 right-0 flex w-full max-w-[480px] flex-col border-l bg-background shadow-2xl ${className}`}
      >
        {children}
      </aside>
    </div>
  );
}

export function InspectorHeader({
  title,
  subtitle,
  actions,
  onClose,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  onClose: () => void;
}) {
  return (
    <header className="flex shrink-0 items-start justify-between gap-3 border-b px-5 py-4">
      <div className="min-w-0">
        <h2 className="truncate text-lg font-semibold tracking-tight">{title}</h2>
        {subtitle && <p className="mt-1 text-xs text-muted-foreground">{subtitle}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {actions}
        <button
          type="button"
          aria-label="Cerrar panel"
          onClick={onClose}
          className="rounded-lg p-2 text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
    </header>
  );
}
