"use client";

import { useEffect, useRef } from "react";
import { X } from "lucide-react";

export function InspectorPanel({
  open,
  onClose,
  title,
  children,
  className = "",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  const panelRef = useRef<HTMLElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; });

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
