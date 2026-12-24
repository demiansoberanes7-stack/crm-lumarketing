"use client";

import { useState } from "react";
import { ContactNameField } from "@/components/contact-picker";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { nextPaymentDate, type DebtFrequency, type IntervalUnit } from "@/lib/debt-dates";
import { parseMoneyToCents } from "@/lib/money";
import { Choice, Field, FIELD_CLASS, FormDialog, MoneyInput, MoreOptions, SELECT_CLASS, sendJson } from "./form-dialog";
import { pesos } from "./cartera-ui";

export type Debt = {
  id: string;
  concept: string;
  creditor: string;
  originalAmount: number;
  remainingAmount: number;
  currency: string;
  paymentAmount: number;
  nextPaymentDate: string | null;
  dueDate: string | null;
  frequency: string;
  customInterval: number | null;
  customIntervalUnit: string | null;
  paymentsMade: number;
  status: string;
  paidAmount: number;
  notes: string | null;
};

const FREQUENCIES: Array<{ value: DebtFrequency; label: string }> = [
  { value: "weekly", label: "Cada semana" },
  { value: "biweekly", label: "Cada 14 días" },
  { value: "monthly", label: "Cada mes" },
  { value: "annual", label: "Cada año" },
  { value: "custom", label: "Otro intervalo" },
];

/** Cuántos pagos faltan y cuándo termina, con el mismo calendario que usa el servidor. */
function plan(balance: number, payment: number, first: string, frequency: DebtFrequency, interval: number, unit: IntervalUnit) {
  const count = Math.ceil(balance / payment);
  if (count > 1200) return { count, last: null };
  let last = first;
  if (first) for (let i = 1; i < count; i++) last = nextPaymentDate(frequency, last, interval, unit, Number(first.slice(8, 10)));
  return { count, last: last || null };
}

export function DebtFormDialog({ debt, onClose, onSaved }: { debt: Debt | null; onClose: () => void; onSaved: () => void }) {
  const [creditor, setCreditor] = useState(debt?.creditor ?? "");
  const [concept, setConcept] = useState(debt?.concept ?? "");
  const [amount, setAmount] = useState("");
  const [mode, setMode] = useState<"once" | "installments">(!debt || debt.frequency === "once" ? "once" : "installments");
  const [payment, setPayment] = useState(debt && debt.frequency !== "once" ? (debt.paymentAmount / 100).toFixed(2) : "");
  const [frequency, setFrequency] = useState<DebtFrequency>(debt && debt.frequency !== "once" ? debt.frequency as DebtFrequency : "monthly");
  const [interval, setIntervalValue] = useState(String(debt?.customInterval ?? 1));
  const [unit, setUnit] = useState<IntervalUnit>((debt?.customIntervalUnit as IntervalUnit | null) ?? "months");
  const [date, setDate] = useState(debt?.nextPaymentDate ?? (debt?.frequency === "once" ? debt.dueDate : null) ?? "");
  const [finalDate, setFinalDate] = useState(debt && debt.frequency !== "once" ? debt.dueDate ?? "" : "");
  const [currency, setCurrency] = useState(debt?.currency ?? "MXN");
  const [notes, setNotes] = useState(debt?.notes ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const balance = debt ? debt.remainingAmount : parseMoneyToCents(amount) ?? 0;
  const installment = mode === "once" ? balance : parseMoneyToCents(payment) ?? 0;
  const every = Number(interval);
  const validInterval = frequency !== "custom" || (Number.isInteger(every) && every >= 1 && every <= 365);
  const preview = mode === "installments" && balance > 0 && installment > 0 && installment <= balance && validInterval
    ? plan(balance, installment, date, frequency, every, unit)
    : null;

  async function submit() {
    if (!creditor.trim()) return setError("Escribe a quién le debes.");
    if (!concept.trim()) return setError("Escribe de qué es la deuda.");
    if (balance <= 0) return setError("Escribe cuánto debes.");
    if (mode === "installments" && installment <= 0) return setError("Escribe de cuánto es cada pago.");
    if (installment > balance) return setError(`Cada pago no puede ser mayor a lo que debes (${pesos(balance, currency)}).`);
    if (!validInterval) return setError("Escribe cada cuánto pagas, entre 1 y 365.");
    if (!date) return setError(mode === "once" ? "Elige la fecha en que tienes que pagar." : "Elige la fecha del próximo pago.");
    setBusy(true);
    setError("");
    const monthly = mode === "installments" && frequency === "monthly";
    const body = {
      creditor: creditor.trim(),
      concept: concept.trim(),
      currency,
      paymentAmount: installment,
      frequency: mode === "once" ? "once" : frequency,
      customInterval: mode === "installments" && frequency === "custom" ? every : null,
      customIntervalUnit: mode === "installments" && frequency === "custom" ? unit : null,
      nextPaymentDate: date,
      dueDate: mode === "once" ? date : finalDate || null,
      notes: notes.trim() || null,
      ...(debt && debt.nextPaymentDate === date ? {} : { paymentDay: monthly ? Number(date.slice(8, 10)) : null }),
    };
    const failure = debt
      ? await sendJson(`/api/debts/${debt.id}`, "PATCH", body)
      : await sendJson("/api/debts", "POST", {
          ...body,
          originalAmount: balance,
          totalPayments: mode === "once" ? 1 : preview && preview.count <= 1200 ? preview.count : null,
        });
    setBusy(false);
    if (failure) setError(failure);
    else onSaved();
  }

  return (
    <FormDialog
      title={debt ? "Editar deuda" : "Agregar deuda"}
      description={debt ? `Saldo actual: ${pesos(debt.remainingAmount, debt.currency)}` : "Algo que tu negocio tiene que pagar."}
      submitLabel={debt ? "Guardar cambios" : "Guardar deuda"}
      busy={busy}
      error={error}
      onSubmit={() => void submit()}
      onClose={onClose}
    >
      <div className="space-y-1.5 text-sm">
        <label className="font-medium" htmlFor="debt-creditor">¿A quién le debes?</label>
        <ContactNameField id="debt-creditor" label="¿A quién le debes?" inputClassName={FIELD_CLASS} placeholder="Ej. Banco, proveedor, persona" value={creditor} onChange={(name) => setCreditor(name.slice(0, 255))} />
      </div>
      <Field label="¿De qué es?"><Input className={FIELD_CLASS} maxLength={255} placeholder="Ej. Préstamo, publicidad, equipo" value={concept} onChange={(e) => setConcept(e.target.value)} /></Field>
      {!debt && <Field label="¿Cuánto debes?"><MoneyInput label="Cuánto debes" value={amount} onChange={setAmount} /></Field>}
      <Choice label="¿Cómo la vas a pagar?" value={mode} onChange={setMode} options={[{ value: "once", label: "Un solo pago" }, { value: "installments", label: "En varios pagos" }]} />
      {mode === "installments" && <>
        <div className="grid grid-cols-2 gap-3">
          <Field label="¿De cuánto?"><MoneyInput label="Monto de cada pago" value={payment} onChange={setPayment} /></Field>
          <Field label="¿Cada cuándo?">
            <select aria-label="Cada cuándo se paga" className={SELECT_CLASS} value={frequency} onChange={(e) => setFrequency(e.target.value as DebtFrequency)}>
              {FREQUENCIES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
          </Field>
        </div>
        {frequency === "custom" && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Cada"><Input className={FIELD_CLASS} inputMode="numeric" value={interval} onChange={(e) => setIntervalValue(e.target.value)} /></Field>
            <Field label="Periodo">
              <select className={SELECT_CLASS} value={unit} onChange={(e) => setUnit(e.target.value as IntervalUnit)}>
                <option value="days">Días</option><option value="weeks">Semanas</option><option value="months">Meses</option>
              </select>
            </Field>
          </div>
        )}
      </>}
      <Field label={mode === "once" ? "¿Cuándo tienes que pagar?" : "¿Cuándo es el próximo pago?"}>
        <Input className={FIELD_CLASS} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
      {preview && (
        <p data-deuda-plan className="rounded-lg bg-secondary p-3 text-sm">
          {preview.count === 1 ? "Con 1 pago terminas" : `Son ${preview.count} pagos`}
          {preview.last && preview.count > 1 ? <>. Terminas en <strong>{new Intl.DateTimeFormat("es-MX", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${preview.last}T00:00:00Z`))}</strong></> : null}.
        </p>
      )}
      <MoreOptions>
        <Field label="Moneda">
          <select className={SELECT_CLASS} value={currency} disabled={Boolean(debt && debt.paymentsMade > 0)} onChange={(e) => setCurrency(e.target.value)}>
            <option value="MXN">Pesos (MXN)</option><option value="USD">Dólares (USD)</option>
            {currency !== "MXN" && currency !== "USD" && <option value={currency}>{currency}</option>}
          </select>
        </Field>
        {mode === "installments" && <Field label="Fecha límite para liquidar" hint="Si pasa esta fecha, todo el saldo se marca como vencido."><Input className={FIELD_CLASS} type="date" value={finalDate} onChange={(e) => setFinalDate(e.target.value)} /></Field>}
        <Field label="Notas"><Textarea className="text-base sm:text-sm" rows={2} maxLength={4000} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      </MoreOptions>
    </FormDialog>
  );
}
