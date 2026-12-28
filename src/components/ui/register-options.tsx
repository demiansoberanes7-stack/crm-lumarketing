"use client";

import { useEffect, useId, useRef } from "react";
import { ChevronRight, X, type LucideIcon } from "lucide-react";

export type RegisterOption<T extends string> = { id: T; icon: LucideIcon; label: string; description: string };

/** Lo que se puede registrar en un módulo, explicado con palabras del día a día. */
export function RegisterOptions<T extends string>({ options, onPick, disabled }: { options: RegisterOption<T>[]; onPick: (id: T) => void; disabled?: boolean }) {
  return (
    <ul className="space-y-2">
      {options.map(({ id, icon: Icon, label, description }) => (
        <li key={id}>
          <button
            type="button"
            data-register-option={id}
            disabled={disabled}
            onClick={() => onPick(id)}
            className="flex min-h-16 w-full items-center gap-3 rounded-xl border bg-card px-3.5 py-3 text-left transition-colors hover:border-foreground disabled:opacity-50"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent"><Icon className="h-5 w-5" aria-hidden /></span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{label}</span>
              <span className="block text-sm text-text-2">{description}</span>
            </span>
            <ChevronRight className="h-5 w-5 shrink-0 text-text-2" aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  );
}

/**
 * Ventana del botón único «Registrar»: en vez de un botón por cada cosa, pregunta
 * qué se va a registrar y abre la captura que toca.
 */
export function RegisterDialog<T extends string>({ title = "Registrar", question = "¿Qué quieres registrar?", options, disabled, error, onPick, onClose }: {
  title?: string;
  question?: string;
  options: RegisterOption<T>[];
  disabled?: boolean;
  error?: string;
  onPick: (id: T) => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") close.current(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="sheet-overlay fixed inset-0 z-50 flex items-end justify-center bg-overlay sm:items-center sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
        className="sheet sheet-flush flex max-h-[92dvh] w-full max-w-md flex-col rounded-t-2xl border bg-card shadow-xl outline-none sm:rounded-2xl"
      >
        <div className="sheet-head flex items-start justify-between gap-3 border-b px-4 py-4 sm:px-5">
          <div className="min-w-0">
            <h3 id={titleId} className="font-semibold">{title}</h3>
            <p className="mt-0.5 text-sm text-text-2">{question}</p>
          </div>
          <button type="button" aria-label="Cerrar" onClick={onClose} className="-mr-2 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-text-2 hover:bg-accent">
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-4 sm:px-5">
          {error && <p role="alert" className="mb-3 rounded-lg bg-danger-tint px-3 py-2 text-sm text-danger-text">{error}</p>}
          <RegisterOptions options={options} disabled={disabled} onPick={onPick} />
        </div>
      </div>
    </div>
  );
}
