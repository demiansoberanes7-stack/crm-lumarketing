"use client";

import { useState, type ReactNode } from "react";
import { Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Un dato que se lee y se corrige en el mismo sitio.
 *
 * El lápiz cambia ESE renglón por su editor; guardar manda solo ese dato. Así
 * la ficha no necesita repetir debajo un formulario con todo lo que ya se lee.
 */
export function EditableField<T>({
  label,
  value,
  display,
  onSave,
  validate,
  children,
  disabled = false,
  error,
  hideLabel = false,
  editLabel,
  className,
  labelClassName,
}: {
  label: string;
  /** Valor guardado; el borrador arranca de aquí cada vez que se abre. */
  value: T;
  display: ReactNode;
  /** Devuelve si se guardó: solo entonces se cierra el editor. */
  onSave: (draft: T) => Promise<boolean>;
  /** Mensaje si el borrador no se puede guardar. */
  validate?: (draft: T) => string | null;
  children: (draft: T, setDraft: (next: T) => void) => ReactNode;
  disabled?: boolean;
  /** Fallo del último guardado, mostrado junto al dato que se editaba. */
  error?: string | null;
  hideLabel?: boolean;
  editLabel?: string;
  className?: string;
  labelClassName?: string;
}) {
  const [draft, setDraft] = useState<T | null>(null);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const problem = editing ? validate?.(draft as T) ?? null : null;

  function open() {
    setDraft(value);
    setFailed(false);
    setEditing(true);
  }

  async function save() {
    if (problem || saving) return;
    setSaving(true);
    const ok = await onSave(draft as T);
    setSaving(false);
    setFailed(!ok);
    if (ok) setEditing(false);
  }

  if (editing) {
    return (
      <form
        className={cn("space-y-2 rounded-lg border bg-subtle p-3", className)}
        aria-label={`Editar ${label.toLowerCase()}`}
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <p className={cn("text-xs font-semibold text-text-2", labelClassName)}>{label}</p>
        {children(draft as T, setDraft)}
        {(problem || (failed && error)) && (
          <p role="alert" className="text-xs text-danger-text">{problem ?? error}</p>
        )}
        <div className="flex gap-2">
          <Button type="submit" size="sm" disabled={saving || disabled || problem !== null}>
            {saving ? "Guardando…" : "Guardar"}
          </Button>
          <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={() => setEditing(false)}>
            Cancelar
          </Button>
        </div>
      </form>
    );
  }

  return (
    <div className={cn("flex items-start gap-2", className)}>
      <div className="min-w-0 flex-1">
        {!hideLabel && <p className={cn("text-xs font-medium text-text-2", labelClassName)}>{label}</p>}
        <div className="break-words text-sm">{display}</div>
      </div>
      <button
        type="button"
        onClick={open}
        disabled={disabled}
        aria-label={editLabel ?? `Editar ${label.toLowerCase()}`}
        title={editLabel ?? `Editar ${label.toLowerCase()}`}
        className="-my-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-text-2 hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
      >
        <Pencil className="h-4 w-4" strokeWidth={1.8} aria-hidden />
      </button>
    </div>
  );
}
