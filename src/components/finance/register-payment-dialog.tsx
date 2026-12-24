"use client";

import { useState } from "react";
import { parseMoneyToCents } from "@/lib/money";
import { randomUuid } from "@/lib/utils";
import { Field, FormDialog, MoneyInput, SELECT_CLASS } from "./form-dialog";
import { pesos } from "./cartera-ui";

export type PaymentTarget = {
  title: string;
  description: string;
  suggested: number;
  max: number;
  currency: string;
  /** Nombre del botón que llena todo el saldo; se omite si coincide con lo sugerido. */
  maxLabel: string;
};

/** El monto llega lleno con lo que toca pagar; solo hay que confirmarlo o cambiarlo. */
export function RegisterPaymentDialog({ target, submitLabel, onPay, onClose, onSaved }: {
  target: PaymentTarget;
  submitLabel: string;
  onPay: (payment: { amount: number; method: string; requestId: string }) => Promise<string | null>;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [amount, setAmount] = useState((target.suggested / 100).toFixed(2));
  const [method, setMethod] = useState("Transferencia");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Un solo id por ventana: reintentar tras un corte de red no duplica el pago.
  const [requestId] = useState(() => randomUuid());

  async function submit() {
    const cents = parseMoneyToCents(amount) ?? 0;
    if (cents <= 0) return setError("Escribe cuánto se pagó.");
    if (cents > target.max) return setError(`El pago no puede ser mayor a ${pesos(target.max, target.currency)}.`);
    setBusy(true);
    setError("");
    const failure = await onPay({ amount: cents, method, requestId });
    setBusy(false);
    if (failure) setError(failure);
    else onSaved();
  }

  return (
    <FormDialog title={target.title} description={target.description} submitLabel={submitLabel} busy={busy} error={error} onSubmit={() => void submit()} onClose={onClose}>
      <Field label="¿Cuánto se pagó?"><MoneyInput label="Monto del pago" value={amount} onChange={setAmount} /></Field>
      {target.max !== target.suggested && (
        <div className="flex flex-wrap gap-2">
          {[{ label: "Lo que toca", cents: target.suggested }, { label: target.maxLabel, cents: target.max }].map((option) => (
            <button key={option.label} type="button" onClick={() => setAmount((option.cents / 100).toFixed(2))} className="min-h-9 rounded-full border border-border-strong px-3 text-xs font-medium hover:border-foreground">
              {option.label}: {pesos(option.cents, target.currency)}
            </button>
          ))}
        </div>
      )}
      <Field label="¿Cómo se pagó?">
        <select aria-label="Método de pago" className={SELECT_CLASS} value={method} onChange={(event) => setMethod(event.target.value)}>
          {["Transferencia", "Efectivo", "Tarjeta", "Depósito"].map((option) => <option key={option}>{option}</option>)}
        </select>
      </Field>
    </FormDialog>
  );
}
