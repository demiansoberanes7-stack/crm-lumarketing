"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import type { LucideIcon } from "lucide-react";
import { FieldMarks } from "@/components/ui/field-icon";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import { Textarea } from "@/components/ui/textarea";
import type { Choice } from "@/components/ui/choice-field";
import { focusSoftly } from "@/lib/soft-focus";
import { cn } from "@/lib/utils";

// En el servidor `useLayoutEffect` solo avisa que no corre.
const useBrowserLayoutEffect = typeof window === "undefined" ? () => {} : useLayoutEffect;

type Kind = "text" | "tel" | "email" | "url" | "date" | "money" | "area" | "select";

/** Guarda una ficha y, si el servidor la rechaza, lanza su motivo. */
export async function patchRecord(url: string, body: Record<string, unknown>): Promise<void> {
  const response = await fetch(url, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => null);
  if (response?.ok) return;
  const data = await response?.json().catch(() => null) as { error?: { message?: string } } | null;
  throw new Error(data?.error?.message ?? "No se guardó. Revisa tu conexión e intenta de nuevo.");
}

const VALUE = "block w-full min-w-0 rounded-md py-1 text-left text-sm max-md:text-base";
const UNDERLINE = "underline decoration-border-strong decoration-dotted underline-offset-4";
/** En el teléfono, todo el renglón se toca con el pulgar. */
const EDITABLE = "cursor-pointer max-md:min-h-11 hover:bg-accent active:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * Dato de una ficha que se corrige ahí mismo: se toca el texto, se escribe y al
 * salir (o con Enter) se guarda solo ese dato. Escape lo deja como estaba. Sin
 * `onSave` es de solo lectura.
 */
export function InlineField({
  label, value, display, kind = "text", options = [], onSave, required = false,
  limit, placeholder, tone, allowText, hideLabel = false, className, valueClassName, action, icon,
}: {
  label: string;
  /** Valor editable, en texto: «1200.00», «2026-12-25», la clave de la opción… */
  value: string;
  /** Cómo se lee, si no es igual al valor. */
  display?: string | null;
  kind?: Kind;
  options?: Choice[];
  onSave?: (value: string) => Promise<void>;
  required?: boolean;
  limit?: number;
  placeholder?: string;
  tone?: string;
  /** Montos que también admiten texto. */
  allowText?: boolean;
  hideLabel?: boolean;
  className?: string;
  valueClassName?: string;
  /** Algo junto al nombre del dato, como «Llamar». */
  action?: React.ReactNode;
  /** Si el icono que le toca por su nombre no le queda. */
  icon?: LucideIcon;
}) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const saving = useRef(false);
  const shown = display ?? value;

  const writing = draft !== null && kind !== "select";
  // En lugar de `autoFocus`, que en iPhone empuja toda la pantalla.
  useBrowserLayoutEffect(() => {
    const field = writing ? document.getElementById(id) : null;
    if (field) focusSoftly(field);
  }, [writing, id]);

  async function commit(next: string) {
    if (saving.current) return;
    const clean = next.trim();
    if (clean === value.trim()) { setDraft(null); setError(""); return; }
    if (required && !clean) { setError(`${label} no puede quedar vacío.`); return; }
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      await onSave!(clean);
      setDraft(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se guardó.");
      // Un selector vuelve a lo guardado; lo escrito a mano no se pierde.
      if (kind === "select") setDraft(null);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  function cancel() { setDraft(null); setError(""); }

  const control = {
    id, disabled: busy, placeholder, "aria-invalid": Boolean(error),
    onBlur: () => { if (draft !== null) void commit(draft); },
    onKeyDown: (event: React.KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); cancel(); }
      if (event.key === "Enter" && kind !== "area") { event.preventDefault(); void commit(draft ?? value); }
    },
  };

  return (
    <div className={cn("min-w-0", writing && "max-md:col-span-full", className)} data-inline-field={label} data-readonly={onSave ? undefined : ""} data-editing={writing ? "" : undefined}>
      <FieldMarks label={label} icon={icon} go={!onSave ? undefined : kind === "select" ? "choose" : "edit"} />
      <div data-field-label className={cn("flex items-baseline justify-between gap-2", hideLabel && "sr-only")}>
        <label htmlFor={id} className="text-xs !font-bold text-foreground max-md:!text-[13px] max-md:!text-text-2">{label}</label>
        {action}
      </div>
      {!onSave ? (
        <p id={id} data-field-value className={cn(VALUE, "break-words", shown ? tone : "text-muted-foreground", valueClassName)}>{shown || "Sin capturar"}</p>
      ) : kind === "select" ? (
        <select
          data-field-value
          id={id}
          value={draft ?? value}
          disabled={busy}
          onChange={(event) => { setDraft(event.target.value); void commit(event.target.value); }}
          className={cn(VALUE, EDITABLE, UNDERLINE, "appearance-none truncate border-0 max-md:!bg-none max-md:!pr-0 bg-transparent", value ? tone : "text-muted-foreground", valueClassName)}
        >
          {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      ) : draft === null ? (
        <button
          data-field-value
          id={id}
          type="button"
          aria-label={`${label}: ${shown || "sin capturar"}. Editar`}
          onClick={() => { setError(""); setDraft(value); }}
          className={cn(VALUE, EDITABLE, "flex items-center", shown ? tone : "text-muted-foreground", valueClassName)}
        >
          <span className={cn("min-w-0 whitespace-pre-wrap break-words", UNDERLINE)}>{shown || "Sin capturar"}</span>
        </button>
      ) : kind === "money" ? (
        <NumberInput {...control} min={0} allowText={allowText} maxLength={limit} value={draft} onValueChange={setDraft} />
      ) : kind === "area" ? (
        <Textarea {...control} rows={4} maxLength={limit} value={draft} onChange={(event) => setDraft(event.target.value)} />
      ) : (
        <Input {...control} type={kind} maxLength={limit} value={draft} onChange={(event) => setDraft(event.target.value)} />
      )}
      {busy && <p role="status" className="text-xs text-muted-foreground">Guardando…</p>}
      {error && <p role="alert" className="text-xs text-danger-text">{error}</p>}
    </div>
  );
}
