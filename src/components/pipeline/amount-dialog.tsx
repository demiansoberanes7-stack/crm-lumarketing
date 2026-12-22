"use client";

import { useState } from "react";
import { formatMoneyCents, parseMoneyToCents } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PriorityPicker } from "./priority-picker";
import type { PriorityValue } from "@/lib/types";

/**
 * Monto y prioridad de un trato: los dos datos que el dueño ajusta desde el
 * tablero sin abrir nada más.
 *
 * Acepta lo que el dueño escriba —"12,500", "$12 500.50"— porque nadie teclea
 * centavos, y guarda centavos enteros. Vacío BORRA el monto: un trato sin
 * número no vale cero, simplemente no se sabe, y esa diferencia se nota en el
 * total de la columna.
 */
export function AmountDialog({
  leadName,
  currency,
  amountCents,
  priority,
  onPriorityChange,
  onCancel,
  onSave,
}: {
  leadName: string;
  currency: string;
  amountCents: number | null;
  priority: PriorityValue | null;
  /** Se guarda al instante; false mantiene el diálogo abierto para corregir. */
  onPriorityChange: (value: PriorityValue | null) => Promise<boolean>;
  onCancel: () => void;
  onSave: (cents: number | null) => Promise<boolean>;
}) {
  const [texto, setTexto] = useState(
    amountCents === null ? "" : (amountCents / 100).toFixed(2)
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function changePriority(value: PriorityValue | null) {
    if (saving) return;
    setSaving(true);
    setError(null);
    const saved = await onPriorityChange(value);
    if (!saved) setError("No se pudo guardar la prioridad. Inténtalo de nuevo.");
    setSaving(false);
  }

  async function save() {
    if (saving || invalido) return;
    setSaving(true);
    setError(null);
    const saved = await onSave(parsed);
    if (!saved) {
      setError("No se pudo guardar el monto. Inténtalo de nuevo.");
      setSaving(false);
    }
  }
  const parsed = texto.trim() ? parseMoneyToCents(texto) : null;
  const invalido = texto.trim().length > 0 && parsed === null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-overlay p-4 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label="Monto y prioridad"
    >
      <div className="my-auto max-h-[85dvh] w-full max-w-sm overflow-y-auto rounded-lg border bg-card p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-pop">
        <h3 className="font-semibold">Monto y prioridad</h3>
        <p className="mt-0.5 text-xs text-text-3">{leadName}</p>

        <label className="mt-3 block text-xs font-medium" htmlFor="monto">
          Cuánto vale este trato ({currency})
        </label>
        <Input
          id="monto"
          value={texto}
          inputMode="decimal"
          autoFocus
          onChange={(e) => setTexto(e.target.value)}
          placeholder="12,500.00"
          className="mt-1"
        />
        {invalido ? (
          <p className="mt-1 text-xs text-danger-text">
            No reconozco ese número. Escríbelo como 12500 o 12,500.00
          </p>
        ) : (
          <p className="mt-1 text-xs text-text-3">
            {parsed === null
              ? "Déjalo vacío para quitar el monto."
              : `Se guardará como ${formatMoneyCents(parsed, currency)}`}
          </p>
        )}

        <div className="mt-4">
          <p className="text-xs font-medium">Prioridad</p>
          <div className="mt-1.5">
            <PriorityPicker value={priority} onChange={(value) => void changePriority(value)} />
          </div>
        </div>

        {error && <p role="alert" className="mt-3 text-xs text-danger-text">{error}</p>}

        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" disabled={saving} onClick={onCancel}>
            Cancelar
          </Button>
          <Button disabled={invalido || saving} onClick={() => void save()}>
            {saving ? "Guardando…" : "Guardar"}
          </Button>
        </div>
      </div>
    </div>
  );
}
