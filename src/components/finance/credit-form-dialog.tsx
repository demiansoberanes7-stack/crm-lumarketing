"use client";

import { useEffect, useState } from "react";
import { ContactPicker, type ContactPickerOption } from "@/components/contact-picker";
import { MemberPicker } from "@/components/member-picker";
import { Input } from "@/components/ui/input";
import { shortDate } from "@/lib/cartera";
import { addMonthsIso } from "@/lib/debt-dates";
import { partyFields, partyId } from "@/lib/party";
import { parseMoneyToCents } from "@/lib/money";
import { Choice, CurrencyField, Field, FIELD_CLASS, FormDialog, MoneyInput, MoreOptions, SELECT_CLASS, sendJson } from "./form-dialog";
import { pesos } from "./cartera-ui";

type PropertyOption = { id: string; name: string; tipo?: "producto" | "inmueble"; caracteristicas: Record<string, string> | null };
export type ContractOption = { id: string; contactId: string | null; supplierId?: string | null; propertyName?: string | null; monthlyRent: number; currency: string };

const MAX_MONTHS = 120;

function propertyLabel(property: PropertyOption): string {
  const code = Object.entries(property.caracteristicas ?? {}).find(([key]) => ["código", "codigo", "code"].includes(key.trim().toLowerCase()))?.[1];
  return code ? `${property.name} · ${code}` : property.name;
}

export function CreditFormDialog({ contracts, onClose, onSaved }: { contracts: ContractOption[]; onClose: () => void; onSaved: () => void }) {
  const [contact, setContact] = useState<ContactPickerOption | null>(null);
  const [mode, setMode] = useState<"once" | "monthly">("monthly");
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState("MXN");
  const [months, setMonths] = useState("12");
  const [date, setDate] = useState("");
  const [concept, setConcept] = useState("");
  const [contractId, setContractId] = useState("");
  const [propertyId, setPropertyId] = useState("");
  const [assignedUserId, setAssignedUserId] = useState<string | null>(null);
  const [properties, setProperties] = useState<PropertyOption[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    void fetch("/api/catalog?limit=500")
      .then((res) => res.ok ? res.json() as Promise<{ products?: PropertyOption[] }> : { products: [] })
      .then((data) => setProperties((data.products ?? []).filter((item) => item.tipo === "inmueble")))
      .catch(() => setProperties([]));
  }, []);

  const cents = parseMoneyToCents(amount) ?? 0;
  const count = Number(months);
  const validCount = Number.isInteger(count) && count >= 1 && count <= MAX_MONTHS;
  const lastDate = date && validCount ? addMonthsIso(date, count - 1) : null;
  const own = contact ? contracts.filter((contract) => partyId(contract) === contact.id) : [];

  async function submit() {
    if (!contact) return setError("Elige quién te debe.");
    if (mode === "once" && !concept.trim()) return setError("Escribe de qué es el cobro.");
    if (cents <= 0) return setError(mode === "once" ? "Escribe cuánto te debe." : "Escribe cuánto paga cada mes.");
    if (mode === "monthly" && !validCount) return setError(`Escribe cuántos meses, entre 1 y ${MAX_MONTHS}.`);
    if (!date) return setError(mode === "once" ? "Elige la fecha de pago." : "Elige la fecha del primer pago.");
    setBusy(true);
    setError("");
    const failure = mode === "once"
      ? await sendJson("/api/rentas/cargos", "POST", { concept: concept.trim(), amount: cents, currency, dueDate: date, ...partyFields(contact.id), contractId: contractId || null })
      : await sendJson("/api/rentas/contratos", "POST", {
          ...partyFields(contact.id),
          inventoryId: propertyId || null,
          tenantName: contact.name?.trim() || "Cliente",
          monthlyRent: cents,
          currency,
          startDate: date,
          endDate: lastDate,
          paymentDay: Number(date.slice(8, 10)),
          assignedUserId,
        });
    setBusy(false);
    if (failure) setError(failure);
    else onSaved();
  }

  return (
    <FormDialog title="Agregar cobro" description="Dinero que un cliente, prospecto o proveedor te tiene que pagar." submitLabel="Guardar" busy={busy} error={error} onSubmit={() => void submit()} onClose={onClose}>
      <ContactPicker
        label="¿Quién te debe?"
        defaultKind="cliente"
        value={contact?.id ?? null}
        selectedContact={contact}
        onChange={(_id, next) => { setContact(next ?? null); setContractId(""); setAssignedUserId(next?.assignedUserId ?? null); }}
      />
      <Choice label="¿Cómo te va a pagar?" value={mode} onChange={setMode} options={[{ value: "monthly", label: "Cada mes" }, { value: "once", label: "Un solo pago" }]} />
      {mode === "once" && <Field label="¿De qué es?"><Input className={FIELD_CLASS} maxLength={100} placeholder="Ej. Enganche, comisión, seguro" value={concept} onChange={(e) => setConcept(e.target.value)} /></Field>}
      {mode === "once" ? (
        <Field label="¿Cuánto te debe?"><MoneyInput label="Cuánto te debe" value={amount} onChange={setAmount} /></Field>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <Field label="¿Cuánto al mes?"><MoneyInput label="Pago mensual" value={amount} onChange={setAmount} /></Field>
          <Field label="¿Cuántos meses?"><Input className={FIELD_CLASS} inputMode="numeric" value={months} onChange={(e) => setMonths(e.target.value)} /></Field>
        </div>
      )}
      <CurrencyField value={currency} onChange={setCurrency} />
      <Field label={mode === "once" ? "¿Cuándo te tiene que pagar?" : "¿Cuándo es el primer pago?"}>
        <Input className={FIELD_CLASS} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
      {mode === "monthly" && cents > 0 && validCount && (
        <p data-credito-plan className="rounded-lg bg-secondary p-3 text-sm">
          {count} {count === 1 ? "pago" : "pagos"} de {pesos(cents, currency)}, <strong>{pesos(cents * count, currency)}</strong> en total.{lastDate ? ` El último es el ${shortDate(lastDate)}.` : ""}
        </p>
      )}
      {mode === "monthly" ? (
        <MoreOptions>
          <Field label="Propiedad">
            <select className={SELECT_CLASS} value={propertyId} onChange={(e) => setPropertyId(e.target.value)}>
              <option value="">Sin propiedad</option>
              {properties.map((property) => <option key={property.id} value={property.id}>{propertyLabel(property)}</option>)}
            </select>
          </Field>
          <MemberPicker label="Responsable del crédito" value={assignedUserId} onChange={setAssignedUserId} />
        </MoreOptions>
      ) : own.length > 0 && (
        <Field label="¿Es parte de un crédito?">
          <select className={SELECT_CLASS} value={contractId} onChange={(e) => { setContractId(e.target.value); const part = own.find((contract) => contract.id === e.target.value); if (part) setCurrency(part.currency); }}>
            <option value="">No, es un cobro aparte</option>
            {own.map((contract) => <option key={contract.id} value={contract.id}>{contract.propertyName ?? "Crédito"} · {pesos(contract.monthlyRent, contract.currency)} al mes</option>)}
          </select>
        </Field>
      )}
    </FormDialog>
  );
}
