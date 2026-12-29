"use client";

import { useEffect, useState } from "react";
import { Choice, CurrencyField, Field, FIELD_CLASS, MoneyInput, SELECT_CLASS } from "@/components/finance/form-dialog";
import { Input } from "@/components/ui/input";
import { StepDialog } from "@/components/ui/step-dialog";
import { Textarea } from "@/components/ui/textarea";

type Property = { id: string; name: string; tipo: "producto" | "inmueble"; price: number; currency: string };
type Member = { userId: string; name: string };
type PropertyStatus = "vendido" | "rentado" | "igual";
export type ClosingPrefill = { offerId?: string; quoteId?: string; productId?: string | null; amountCents?: number | null; currency?: string; advisorUserId?: string | null };

const today = () => { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`; };
const cents = (value: string) => (Number(value) > 0 ? Math.round(Number(value) * 100) : null);

/** Captura de un cierre. Desde una oferta o cotización aceptada llega con sus datos puestos. */
export function ClosingDialog({ contactId, contactName, prefill = {}, canCharge, canAssign, onSaved, onClose }: {
  contactId: string;
  contactName: string;
  prefill?: ClosingPrefill;
  canCharge: boolean;
  canAssign: boolean;
  onSaved: () => void;
  onClose: () => void;
}) {
  const [properties, setProperties] = useState<Property[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [productId, setProductId] = useState(prefill.productId ?? "");
  const [amount, setAmount] = useState(prefill.amountCents ? (prefill.amountCents / 100).toFixed(2) : "");
  const [currency, setCurrency] = useState(prefill.currency ?? "MXN");
  const [date, setDate] = useState(today);
  const [advisorUserId, setAdvisorUserId] = useState(prefill.advisorUserId ?? "");
  const [earning, setEarning] = useState("");
  const [propertyStatus, setPropertyStatus] = useState<PropertyStatus>("vendido");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const property = properties.find((item) => item.id === productId);

  useEffect(() => {
    const read = (url: string) => fetch(url).then((res) => (res.ok ? res.json() : null)).catch(() => null);
    void read("/api/catalog?limit=500").then((data) => setProperties(((data?.products ?? []) as Property[]).filter((item) => item.tipo === "inmueble")));
    if (canAssign) void read("/api/members").then((data) => setMembers(data?.members ?? []));
  }, [canAssign]);

  async function save() {
    setBusy(true);
    setError("");
    const res = await fetch(`/api/contacts/${contactId}/cierres`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        offerId: prefill.offerId, quoteId: prefill.quoteId, productId: productId || null, amountCents: cents(amount), currency,
        // El día elegido, a mediodía local: así no cambia de fecha por la zona horaria.
        closedAt: date === today() ? undefined : new Date(`${date}T12:00:00`).toISOString(),
        ...(canAssign ? { advisorUserId: advisorUserId || null } : {}),
        ...(canCharge && !prefill.quoteId ? { earningCents: cents(earning) } : {}),
        propertyStatus: property && propertyStatus !== "igual" ? propertyStatus : null,
        notes: notes.trim() || null,
      }),
    }).catch(() => null);
    setBusy(false);
    if (res?.ok) return onSaved();
    const data = await res?.json().catch(() => null) as { error?: { message?: string } } | null;
    setError(data?.error?.message ?? "No se pudo guardar el cierre. Inténtalo de nuevo.");
  }

  return (
    <StepDialog
      title="Registrar cierre"
      submitLabel="Guardar cierre"
      busy={busy}
      error={error}
      onSubmit={() => void save()}
      onClose={onClose}
      steps={[
        {
          title: "¿Qué se cerró?",
          hint: contactName,
          check: () => (!date || date > today() ? "Elige la fecha del cierre; no puede ser futura." : null),
          content: <>
            <Field label="Propiedad" hint={prefill.offerId ? "Es la de la oferta." : "Opcional."}>
              <select aria-label="Propiedad" className={SELECT_CLASS} value={productId} disabled={Boolean(prefill.offerId)} onChange={(event) => {
                setProductId(event.target.value);
                const next = properties.find((item) => item.id === event.target.value);
                if (next && !prefill.quoteId) { setAmount((next.price / 100).toFixed(2)); setCurrency(next.currency); }
              }}>
                <option value="">Sin propiedad</option>
                {properties.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </Field>
            <Field label="Fecha del cierre"><Input aria-label="Fecha del cierre" className={FIELD_CLASS} type="date" max={today()} value={date} onChange={(event) => setDate(event.target.value)} /></Field>
            {canAssign && <Field label="Asesor">
              <select aria-label="Asesor" className={SELECT_CLASS} value={advisorUserId} onChange={(event) => setAdvisorUserId(event.target.value)}>
                <option value="">Sin asesor</option>
                {members.map((member) => <option key={member.userId} value={member.userId}>{member.name}</option>)}
              </select>
            </Field>}
          </>,
        },
        {
          title: "¿Por cuánto?",
          hint: property?.name,
          content: <>
            <Field label="Monto de la operación" hint="Opcional. Es el precio de la propiedad o del trato, no tu ganancia."><MoneyInput label="Monto de la operación" value={amount} onChange={setAmount} /></Field>
            <CurrencyField value={currency} onChange={setCurrency} disabled={Boolean(prefill.offerId || prefill.quoteId)} />
            {canCharge && !prefill.quoteId && <Field label="Lo que vas a cobrar" hint="Opcional. Crea la cuenta por cobrar en Crédito y Balance."><MoneyInput label="Lo que vas a cobrar" value={earning} onChange={setEarning} /></Field>}
            {prefill.quoteId && <p className="text-sm text-text-2">La cotización ya creó su cuenta por cobrar: queda ligada a este cierre.</p>}
            {property && <Choice label="La propiedad queda" value={propertyStatus} onChange={setPropertyStatus} options={[{ value: "vendido", label: "Vendida" }, { value: "rentado", label: "Rentada" }, { value: "igual", label: "Como está" }]} />}
            <Field label="Notas"><Textarea aria-label="Notas" rows={2} maxLength={1000} value={notes} onChange={(event) => setNotes(event.target.value)} /></Field>
          </>,
        },
      ]}
    />
  );
}
