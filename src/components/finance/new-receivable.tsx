"use client";

import { useState } from "react";
import { ContactPicker } from "@/components/contact-picker";
import { Input } from "@/components/ui/input";
import { LimitedInput } from "@/components/ui/limited-field";
import { StepDialog } from "@/components/ui/step-dialog";
import { partyFields } from "@/lib/party";
import { PDF_TEXT_LIMITS } from "@/lib/pdf-text-limits";
import { CurrencyField, Field, FIELD_CLASS, MoneyInput, sendJson } from "./form-dialog";

export function NewReceivable({ onSaved, onClose, onBack }: { onSaved: () => void; onClose: () => void; onBack?: () => void }) {
  const [concept, setConcept] = useState("");
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState("MXN");
  const [contactId, setContactId] = useState<string | null>(null);
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    setBusy(true);
    setError("");
    const failure = await sendJson("/api/finances/receivables", "POST", {
      concept: concept.trim(),
      totalAmount: Math.round(Number(amount) * 100),
      currency,
      ...partyFields(contactId),
      dueDate: date ? new Date(`${date}T12:00:00Z`).toISOString() : undefined,
    });
    setBusy(false);
    if (failure) setError(failure);
    else onSaved();
  }

  return (
    <StepDialog
      title="Agregar cuenta por cobrar"
      submitLabel="Guardar cuenta"
      busy={busy}
      error={error}
      onSubmit={() => void save()}
      onClose={onClose}
      onBack={onBack}
      steps={[
        {
          title: "¿Qué te deben?",
          check: () => concept.trim() ? null : "Escribe de qué es la cuenta.",
          content: <>
            <Field label="Concepto"><LimitedInput className={FIELD_CLASS} limit={PDF_TEXT_LIMITS.financeConcept} placeholder="Ej. Enganche, comisión" value={concept} onChange={(e) => setConcept(e.target.value)} /></Field>
            <ContactPicker label="¿Quién te debe? (opcional)" defaultKind="cliente" value={contactId} onChange={setContactId} />
          </>,
        },
        {
          title: "¿Cuánto y para cuándo?",
          hint: concept.trim(),
          check: () => Number(amount) > 0 ? null : "Escribe cuánto te deben.",
          content: <>
            <Field label="Importe"><MoneyInput label="Importe" value={amount} onChange={setAmount} /></Field>
            <CurrencyField value={currency} onChange={setCurrency} />
            <Field label="Vencimiento (opcional)"><Input className={FIELD_CLASS} type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          </>,
        },
      ]}
    />
  );
}
