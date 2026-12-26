"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import { LimitedInput } from "@/components/ui/limited-field";
import { PDF_TEXT_LIMITS } from "@/lib/pdf-text-limits";
import { ContactPicker } from "@/components/contact-picker";
import { partyFields } from "@/lib/party";
export function NewReceivable({ onSaved, onClose }: { onSaved: () => void; onClose: () => void }) {
  const [concept, setConcept] = useState(""); const [amount, setAmount] = useState("");
  const [contactId, setContactId] = useState<string | null>(null);
  const [date, setDate] = useState(""); const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  return <div className="sheet-overlay fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-overlay p-4 sm:items-center"><form className="sheet my-auto max-h-[85dvh] w-full max-w-md space-y-3 overflow-y-auto rounded-lg border bg-card p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]" onSubmit={async (e) => {
    e.preventDefault(); setBusy(true); setError("");
    const res = await fetch("/api/finances/receivables", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ concept, totalAmount: Math.round(Number(amount) * 100), ...partyFields(contactId), dueDate: date ? new Date(`${date}T12:00:00Z`).toISOString() : undefined }) }).catch(() => null);
    setBusy(false); if (res?.ok) onSaved(); else setError((await res?.json())?.error?.message ?? "No se pudo guardar");
  }}><h3 className="sheet-head font-semibold">Agregar cuenta por cobrar</h3>
    <label className="block">Concepto<LimitedInput required limit={PDF_TEXT_LIMITS.financeConcept} value={concept} onChange={(e) => setConcept(e.target.value)} /></label>
    <label className="block">Importe (MXN)<NumberInput required min={0.01} value={amount} onValueChange={setAmount} /></label>
    <ContactPicker value={contactId} onChange={setContactId} />
    <label className="block">Vencimiento<Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
    {error && <p role="alert" className="text-destructive">{error}</p>}
    <div className="sheet-foot flex gap-2"><Button disabled={busy} type="submit">Guardar cuenta</Button><Button disabled={busy} type="button" variant="outline" onClick={onClose}>Cancelar</Button></div>
  </form></div>;
}
