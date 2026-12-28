"use client";

import { useEffect, useState } from "react";
import { ContactPicker } from "@/components/contact-picker";
import { partyFields } from "@/lib/party";
import { ChoiceField } from "@/components/ui/choice-field";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import { LimitedInput, LimitedTextarea } from "@/components/ui/limited-field";
import { PDF_TEXT_LIMITS } from "@/lib/pdf-text-limits";
import { Label } from "@/components/ui/label";
import { randomUuid } from "@/lib/utils";
import { StepDialog } from "@/components/ui/step-dialog";
import { zonedDateInput } from "@/lib/dates";
import { pesos } from "./cartera-ui";
import { Field, FIELD_CLASS, MoreOptions, PAYMENT_METHODS, SELECT_CLASS } from "./form-dialog";

interface NewPaymentDialogProps {
  onClose: () => void;
  /** Regresa a elegir qué registrar. */
  onBack?: () => void;
  onSaved: () => void;
  timezone?: string;
}

export function NewPaymentDialog({ onClose, onBack, onSaved, timezone }: NewPaymentDialogProps) {
  const [monto, setMonto] = useState("");
  const [metodo, setMetodo] = useState("Efectivo");
  const [referencia, setReferencia] = useState("");
  const [notas, setNotas] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [requestId] = useState(() => randomUuid());
  // «Hoy» en el día del negocio: `toISOString()` manda el día UTC, y desde las
  // 18:00 de la Ciudad de México ya es mañana — el pago quedaba fechado un día
  // después y se salía del periodo consultado.
  const [fecha, setFecha] = useState(() => zonedDateInput(new Date(), timezone));
  const [party, setParty] = useState<string | null>(null);
  const [chargeId, setChargeId] = useState("");
  const [charges, setCharges] = useState<Array<{ id: string; concept: string; totalAmount: number; paidAmount: number }>>([]);
  useEffect(() => { void fetch("/api/charges").then((r) => r.json()).then((d) => setCharges(d.charges)).catch(() => setError("No se pudieron consultar las cuentas por cobrar")); }, []);

  async function handleSave() {
    if (!monto || Number(monto) <= 0) return;
    setSaving(true);
    setError("");
    const res = await fetch("/api/charges", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        requestId,
        chargeId: chargeId || undefined,
        // Al pagar una cuenta, quién paga ya lo dice la cuenta.
        ...(chargeId ? {} : partyFields(party)),
        fecha: new Date(`${fecha}T12:00:00Z`).toISOString(),
        monto: Math.round(Number(monto) * 100),
        metodo,
        referencia: referencia.trim() || undefined,
        notas: notas.trim() || undefined,
      }),
    }).catch(() => null);
    setSaving(false);
    if (res?.ok) onSaved();
    else setError((await res?.json().catch(() => null))?.error?.message ?? "No se pudo registrar el pago");
  }

  const charge = charges.find((item) => item.id === chargeId);
  /** Al elegir una cuenta, el monto llega lleno con lo que falta; se puede cambiar. */
  function chooseCharge(id: string) {
    const next = charges.find((item) => item.id === id);
    setChargeId(id);
    setMonto(next ? ((next.totalAmount - next.paidAmount) / 100).toFixed(2) : "");
  }

  return (
    <StepDialog
      title="Registrar pago"
      busy={saving}
      error={error}
      onSubmit={() => void handleSave()}
      onClose={onClose}
      onBack={onBack}
      steps={[
        {
          title: "¿De quién es el pago?",
          hint: "Dinero que entró a tu negocio.",
          content: <>
            <Field label="¿Es de una cuenta por cobrar?" hint={charge ? "Al guardar, se descuenta de lo que falta." : undefined}>
              <select className={SELECT_CLASS} value={chargeId} onChange={(e) => chooseCharge(e.target.value)}>
                <option value="">No, es un ingreso aparte</option>
                {charges.map((c) => <option value={c.id} key={c.id}>{c.concept} · Pendiente {pesos(c.totalAmount - c.paidAmount)}</option>)}
              </select>
            </Field>
            {!chargeId && <ContactPicker label="¿Quién paga? (opcional)" defaultKind="cliente" value={party} onChange={setParty} />}
          </>,
        },
        {
          title: "¿Cuánto y cómo te pagaron?",
          hint: charge && `${charge.concept} · Faltan ${pesos(charge.totalAmount - charge.paidAmount)}`,
          check: () => Number(monto) > 0 ? fecha ? null : "Elige la fecha del pago." : "Escribe cuánto te pagaron.",
          content: <>
            <div className="space-y-1.5">
              <Label htmlFor="payment-monto">Monto (MXN)</Label>
              <NumberInput id="payment-monto" className={FIELD_CLASS} min={0} placeholder="0.00" value={monto} onValueChange={setMonto} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="payment-metodo">Método de pago</Label>
              <ChoiceField id="payment-metodo" label="Método de pago" value={metodo} onChange={setMetodo} options={PAYMENT_METHODS} className={SELECT_CLASS} />
            </div>
            <Field label="Fecha"><Input className={FIELD_CLASS} type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} /></Field>
            <MoreOptions>
              <div className="space-y-1.5">
                <Label htmlFor="payment-referencia">Referencia</Label>
                <LimitedInput
                  limit={PDF_TEXT_LIMITS.financeReference}
                  id="payment-referencia"
                  className={FIELD_CLASS}
                  placeholder="Opcional"
                  value={referencia}
                  onChange={(e) => setReferencia(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="payment-notas">Notas</Label>
                <LimitedTextarea
                  limit={PDF_TEXT_LIMITS.financeNotes}
                  id="payment-notas"
                  rows={3}
                  placeholder="Opcional"
                  value={notas}
                  onChange={(e) => setNotas(e.target.value)}
                />
              </div>
            </MoreOptions>
          </>,
        },
      ]}
    />
  );
}
