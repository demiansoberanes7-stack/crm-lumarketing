"use client";

import { useEffect, useId, useRef, type FormEvent, type ReactNode } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NumberInput } from "@/components/ui/number-input";
import { CAPTURE_CURRENCIES, CURRENCY_LABELS } from "@/lib/money-totals";
import { cn } from "@/lib/utils";

/** 16px en celular: con menos, Safari hace zoom al tocar el campo. */
export const FIELD_CLASS = "h-11 text-base sm:h-10 sm:text-sm";
export const SELECT_CLASS = cn(FIELD_CLASS, "w-full min-w-0 rounded-md border border-input bg-background px-3");

export const PAYMENT_METHODS = ["Efectivo", "Transferencia", "Tarjeta", "Depósito"].map((value) => ({ value, label: value }));

/** Ventana de captura de Crédito y Deudas: el botón de guardar siempre queda a la vista. */
export function FormDialog({ title, description, submitLabel, busy, error, onSubmit, onClose, children }: {
  title: string;
  description?: string;
  submitLabel: string;
  busy: boolean;
  error: string;
  onSubmit: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const titleId = useId();
  const panel = useRef<HTMLFormElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") close.current(); };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); previous?.focus?.(); };
  }, []);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!busy) onSubmit();
  }

  return (
    <div className="sheet-overlay fixed inset-0 z-50 flex items-end justify-center bg-overlay sm:items-center sm:p-4">
      <form
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        noValidate
        onSubmit={submit}
        // Abierta sobre una ficha, Escape cierra solo esta ventana.
        onKeyDown={(event) => { if (event.key === "Escape" && !event.defaultPrevented) { event.stopPropagation(); onClose(); } }}
        className="sheet sheet-flush flex max-h-[92dvh] w-full max-w-md flex-col rounded-t-2xl border bg-card shadow-xl outline-none sm:rounded-2xl"
      >
        <div className="sheet-head flex items-start justify-between gap-3 border-b px-4 py-4 sm:px-5">
          <div className="min-w-0">
            <h3 id={titleId} className="font-semibold">{title}</h3>
            {description && <p className="mt-0.5 text-sm text-text-2">{description}</p>}
          </div>
          <button type="button" aria-label="Cerrar" onClick={onClose} className="-mr-2 -mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-text-2 hover:bg-accent">
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5">{children}</div>
        <div className="sheet-foot space-y-3 border-t px-4 sm:px-5 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3">
          {error && <p role="alert" className="rounded-md border border-danger-soft bg-danger-tint p-3 text-sm text-danger-text">{error}</p>}
          <Button type="submit" disabled={busy} className="h-11 w-full">{busy ? "Guardando…" : submitLabel}</Button>
        </div>
      </form>
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block min-w-0 space-y-1.5 text-sm">
      <span className="font-medium">{label}</span>
      {children}
      {hint && <span className="block text-xs text-text-2">{hint}</span>}
    </label>
  );
}

/** Acepta «8500», «8,500» o «$8,500.00» y lo muestra como «8,500.00». */
export function MoneyInput({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <span className="relative block">
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-2" aria-hidden>$</span>
      <NumberInput aria-label={label} placeholder="0.00" className={cn(FIELD_CLASS, "pl-7 tabular-nums")} value={value} onValueChange={onChange} />
    </span>
  );
}

/** Pesos o dólares. Una moneda distinta que ya venga guardada se conserva en la lista. */
export function CurrencyField({ value, onChange, disabled }: { value: string; onChange: (value: string) => void; disabled?: boolean }) {
  const options = [...new Set<string>([...CAPTURE_CURRENCIES, value])];
  return (
    <Field label="Moneda">
      <select aria-label="Moneda" className={SELECT_CLASS} value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
        {options.map((currency) => <option key={currency} value={currency}>{CURRENCY_LABELS[currency] ?? currency}</option>)}
      </select>
    </Field>
  );
}

export function Choice<T extends string>({ label, value, options, onChange }: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset data-choice-field className="space-y-1.5 text-sm">
      <legend className="font-medium">{label}</legend>
      <div className="grid grid-cols-2 gap-2">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={value === option.value}
            onClick={() => onChange(option.value)}
            className={cn(
              "min-h-11 rounded-lg border px-3 py-2 text-sm font-medium transition-colors",
              value === option.value ? "border-foreground bg-foreground text-background" : "border-border-strong text-text-2 hover:border-foreground"
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export function MoreOptions({ children }: { children: ReactNode }) {
  return (
    <details className="rounded-lg border">
      <summary className="cursor-pointer px-3 py-3 text-sm font-medium text-text-2">Más opciones</summary>
      <div className="space-y-4 border-t px-3 py-3">{children}</div>
    </details>
  );
}

/** Petición JSON con un mensaje legible si falla; `null` significa que se guardó. */
export async function sendJson(url: string, method: "POST" | "PATCH" | "DELETE", body?: unknown): Promise<string | null> {
  const res = await fetch(url, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => null);
  if (!res) return "No hay conexión. Revisa tu internet e intenta de nuevo.";
  if (res.ok) return null;
  const data = await res.json().catch(() => null) as { error?: { message?: string } } | null;
  return data?.error?.message ?? "No se pudo guardar. Intenta de nuevo.";
}
