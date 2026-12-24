"use client";

import { useEffect, useState } from "react";
import { ContactPicker } from "@/components/contact-picker";
import { partyFields } from "@/lib/party";
import { Button } from "@/components/ui/button";
import { ChoiceField } from "@/components/ui/choice-field";
import { Input } from "@/components/ui/input";
import { LimitedInput, LimitedTextarea } from "@/components/ui/limited-field";
import { PDF_TEXT_LIMITS } from "@/lib/pdf-text-limits";
import { Label } from "@/components/ui/label";
import { randomUuid } from "@/lib/utils";
import { zonedDateInput } from "@/lib/dates";

interface NewPaymentDialogProps {
  onClose: () => void;
  onSaved: () => void;
  timezone?: string;
}

export function NewPaymentDialog({ onClose, onSaved, timezone }: NewPaymentDialogProps) {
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
    else setError((await res?.json())?.error?.message ?? "No se pudo registrar el pago");
  }

  return (
    <div
      className="sheet-overlay fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-overlay p-4 sm:items-center"
      onClick={onClose}
    >
      <div
        className="sheet my-auto max-h-[85dvh] w-full max-w-md overflow-y-auto rounded-lg border bg-card p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="sheet-head mb-4 font-semibold">Registrar Pago</h3>
        <div className="space-y-3">
          {error && <p role="alert" className="text-destructive">{error}</p>}
          <label className="block">Fecha<Input type="date" required value={fecha} onChange={(e) => setFecha(e.target.value)} /></label>
          <label className="block">Cuenta por cobrar<select className="w-full rounded border bg-background p-2" value={chargeId} onChange={(e) => setChargeId(e.target.value)}><option value="">Ingreso independiente</option>{charges.map((c) => <option value={c.id} key={c.id}>{c.concept} · Pendiente ${((c.totalAmount - c.paidAmount) / 100).toFixed(2)}</option>)}</select></label>
          {!chargeId && <ContactPicker label="¿Quién paga? (opcional)" defaultKind="cliente" value={party} onChange={setParty} />}
          <div className="space-y-1.5">
            <Label htmlFor="payment-monto">Monto (MXN)</Label>
            <Input
              id="payment-monto"
              type="number"
              min="0"
              step="0.01"
              placeholder="0.00"
              value={monto}
              onChange={(e) => setMonto(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="payment-metodo">Método de pago</Label>
            <ChoiceField
              id="payment-metodo"
              label="Método de pago"
              value={metodo}
              onChange={(next) => setMetodo(next)}
              options={[
                { value: "Efectivo", label: "Efectivo" },
                { value: "Transferencia", label: "Transferencia" },
                { value: "Tarjeta", label: "Tarjeta" },
                { value: "Depósito", label: "Depósito" },
              ]}
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="payment-referencia">Referencia</Label>
            <LimitedInput
              limit={PDF_TEXT_LIMITS.financeReference}
              id="payment-referencia"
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
        </div>
        <div className="sheet-foot mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button disabled={!monto || Number(monto) <= 0 || saving} onClick={() => void handleSave()}>
            Guardar
          </Button>
        </div>
      </div>
    </div>
  );
}
