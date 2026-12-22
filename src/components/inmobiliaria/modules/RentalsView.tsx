"use client";

import React, { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  CircleDollarSign,
  Clock3,
  FilePlus2,
  Loader2,
  Pencil,
  Plus,
  ReceiptText,
  RefreshCw,
  RotateCcw,
  Wallet,
} from "lucide-react";
import type {
  Advisor,
  Currency,
  Property,
  RentalContract,
  RentalContractDetail,
  RentalPaymentMethod,
  RentPayment,
} from "@/types/crm";
import {
  centsToInput,
  chargeKindLabel,
  formatBusinessDate,
  formatMoney,
  moneyToCents,
  paymentMethodLabel,
  type CreateRentalInput,
  type UpdateRentalInput,
} from "@/lib/crm/rental-api";
import { useInmobiliaria } from "@/components/inmobiliaria/inmobiliaria-context";
import { StatusBadge } from "@/components/inmobiliaria/ui/StatusBadge";
import {
  DataTable,
  Drawer,
  LoadingState,
  Modal,
  SearchInput,
  Tabs,
  type ColumnDef,
} from "@/components/inmobiliaria/ui/Primitives";

const inputClass = "ui-control";
const labelClass = "mb-1.5 block text-xs font-semibold text-text-2";
const primaryButtonClass =
  "inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-primary bg-primary px-3.5 text-xs font-semibold text-primary-foreground shadow-xs transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card";
const secondaryButtonClass =
  "inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-border-strong bg-card px-3 text-xs font-semibold text-text-2 transition-colors hover:bg-hover hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const dangerButtonClass =
  "inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-danger bg-danger px-3 text-xs font-semibold text-destructive-foreground shadow-xs transition-colors hover:bg-danger-text disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card";

type RunAction = (action: () => Promise<void>) => Promise<void>;

type ModalState =
  | { type: "create" }
  | { type: "edit"; contract: RentalContract }
  | { type: "issue"; contract: RentalContract }
  | { type: "adjust"; contract: RentalContract }
  | { type: "payment"; charge: RentPayment }
  | { type: "credit"; contractId: string }
  | { type: "refund"; charge: RentPayment }
  | { type: "renew"; contract: RentalContract }
  | { type: "terminate"; contract: RentalContract };

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function addYear(value: string): string {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCFullYear(date.getUTCFullYear() + 1);
  return date.toISOString().slice(0, 10);
}

function addDay(value: string): string {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

function dateWithinContract(contract: RentalContract): string {
  const today = todayIso();
  if (today < contract.startDate) return contract.startDate;
  if (today > contract.endDate) return contract.endDate;
  return today;
}

function optionalCents(value: string): number {
  const normalized = value.trim().replace(",", ".");
  if (!normalized) return 0;
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) {
    throw new Error("Captura un importe válido con máximo dos decimales");
  }
  const [whole = "0", fraction = ""] = normalized.split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(cents)) throw new Error("El importe es demasiado grande");
  return cents;
}

function Field({ label, children, className = "" }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className={labelClass}>{label}</span>
      {children}
    </label>
  );
}

function FormError({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <div role="alert" className="mb-4 flex items-start gap-2 rounded-lg border border-danger-soft bg-danger-tint p-3 text-xs text-danger-text">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}

function SubmitButton({ busy, children }: { busy: boolean; children: ReactNode }) {
  return (
    <button type="submit" disabled={busy} className={primaryButtonClass}>
      {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
      {children}
    </button>
  );
}

function MoneyLines({ values, tone = "default" }: { values: Record<Currency, number>; tone?: "default" | "positive" | "warning" | "danger" }) {
  const color = {
    default: "text-foreground",
    positive: "text-success-text",
    warning: "text-warning-text",
    danger: "text-danger-text",
  }[tone];
  return (
    <div className={`mt-3 space-y-1 font-sans text-xl font-bold tracking-tight tabular-nums ${color}`}>
      {(["MXN", "USD"] as const).map((currency) => (
        <div key={currency} className="flex items-baseline justify-between gap-3">
          <span>{formatMoney(values[currency], currency)}</span>
          <span className="font-mono text-[10px] font-semibold text-text-3">{currency}</span>
        </div>
      ))}
    </div>
  );
}

function KpiCard({ title, icon, values, subtitle, tone = "default" }: {
  title: string;
  icon: ReactNode;
  values: Record<Currency, number>;
  subtitle: string;
  tone?: "default" | "positive" | "warning" | "danger";
}) {
  return (
    <div className="ui-panel stat-card p-4">
      <div className="flex items-center justify-between gap-3 text-xs font-medium text-text-2">
        <span>{title}</span>
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-subtle text-text-3 [&>svg]:h-4 [&>svg]:w-4">{icon}</span>
      </div>
      <MoneyLines values={values} tone={tone} />
      <p className="mt-3 border-t border-border pt-2.5 text-[11px] leading-relaxed text-text-3">{subtitle}</p>
    </div>
  );
}

function CreateContractForm({ properties, advisors, activeAdvisorId, busy, run, onCreate }: {
  properties: Property[];
  advisors: Advisor[];
  activeAdvisorId: string;
  busy: boolean;
  run: RunAction;
  onCreate: (input: CreateRentalInput) => Promise<void>;
}) {
  const options = useMemo(() => properties.flatMap((property) =>
    property.listings
      .filter((listing) => listing.operation === "Renta" && ["activa", "apartada"].includes(listing.status))
      .map((listing) => ({ value: `${property.id}|${listing.id}`, property, listing })),
  ), [properties]);
  const [selection, setSelection] = useState(options[0]?.value ?? "");
  const selected = options.find((option) => option.value === selection);
  const [tenantName, setTenantName] = useState("");
  const [tenantPhone, setTenantPhone] = useState("");
  const [tenantEmail, setTenantEmail] = useState("");
  const [advisorUserId, setAdvisorUserId] = useState(activeAdvisorId);
  const [monthlyRent, setMonthlyRent] = useState(selected ? centsToInput(selected.listing.priceCents) : "");
  const [deposit, setDeposit] = useState("");
  const [paymentDay, setPaymentDay] = useState("1");
  const [startDate, setStartDate] = useState(todayIso());
  const [endDate, setEndDate] = useState(addYear(todayIso()));
  const [notes, setNotes] = useState("");

  useEffect(() => {
    if (!selection && options[0]) setSelection(options[0].value);
  }, [options, selection]);

  useEffect(() => {
    if (!advisorUserId && activeAdvisorId) setAdvisorUserId(activeAdvisorId);
  }, [activeAdvisorId, advisorUserId]);

  function changeSelection(value: string) {
    setSelection(value);
    const option = options.find((item) => item.value === value);
    if (option) setMonthlyRent(centsToInput(option.listing.priceCents));
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      if (!selected) throw new Error("Selecciona una propiedad con publicación de renta activa o apartada");
      if (!tenantName.trim()) throw new Error("El nombre del inquilino es obligatorio");
      if (endDate < startDate) throw new Error("La finalización no puede ser anterior al inicio");
      await onCreate({
        propertyId: selected.property.id,
        listingId: selected.listing.id,
        tenantContactId: null,
        tenantName: tenantName.trim(),
        tenantPhone: tenantPhone.trim() || null,
        tenantEmail: tenantEmail.trim() || null,
        advisorUserId,
        monthlyRentCents: moneyToCents(monthlyRent),
        depositCents: optionalCents(deposit),
        currency: selected.listing.currency,
        paymentDay: Number(paymentDay),
        startDate,
        endDate,
        notes: notes.trim() || null,
      });
    });
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {options.length === 0 ? (
        <div className="rounded-lg border border-warning-soft bg-warning-tint p-3 text-xs text-warning-text">
          No hay publicaciones de renta activas o apartadas. Crea o activa una publicación desde Propiedades antes de registrar el contrato.
        </div>
      ) : null}
      <Field label="Propiedad y publicación de renta">
        <select aria-label="Propiedad y publicación de renta" className={inputClass} value={selection} onChange={(event) => changeSelection(event.target.value)} required>
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.property.title} · {option.listing.status} · {formatMoney(option.listing.priceCents, option.listing.currency)}
            </option>
          ))}
        </select>
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nombre del inquilino"><input aria-label="Nombre del inquilino" className={inputClass} value={tenantName} onChange={(event) => setTenantName(event.target.value)} maxLength={255} required /></Field>
        <Field label="Teléfono"><input aria-label="Teléfono del inquilino" className={inputClass} value={tenantPhone} onChange={(event) => setTenantPhone(event.target.value)} maxLength={50} /></Field>
        <Field label="Correo electrónico"><input aria-label="Correo del inquilino" className={inputClass} type="email" value={tenantEmail} onChange={(event) => setTenantEmail(event.target.value)} /></Field>
        <Field label="Asesor responsable">
          <select aria-label="Asesor responsable" className={inputClass} value={advisorUserId} onChange={(event) => setAdvisorUserId(event.target.value)} required>
            {advisors.filter((advisor) => advisor.active).map((advisor) => <option key={advisor.id} value={advisor.id}>{advisor.name}</option>)}
          </select>
        </Field>
        <Field label={`Renta mensual (${selected?.listing.currency ?? "MXN"})`}><input aria-label="Renta mensual" className={inputClass} inputMode="decimal" value={monthlyRent} onChange={(event) => setMonthlyRent(event.target.value)} required /></Field>
        <Field label={`Depósito (${selected?.listing.currency ?? "MXN"}, opcional)`}><input aria-label="Depósito del contrato" className={inputClass} inputMode="decimal" value={deposit} onChange={(event) => setDeposit(event.target.value)} placeholder="0.00" /></Field>
        <Field label="Día de pago"><input aria-label="Día de pago" className={inputClass} type="number" min={1} max={31} value={paymentDay} onChange={(event) => setPaymentDay(event.target.value)} required /></Field>
        <Field label="Moneda"><input aria-label="Moneda del contrato" className={`${inputClass} cursor-not-allowed bg-subtle text-text-3`} value={selected?.listing.currency ?? "MXN"} readOnly /></Field>
        <Field label="Inicio"><input aria-label="Inicio del contrato" className={inputClass} type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} required /></Field>
        <Field label="Finalización"><input aria-label="Finalización del contrato" className={inputClass} type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} required /></Field>
      </div>
      <Field label="Notas"><textarea aria-label="Notas del contrato" className={`${inputClass} h-20 py-2`} value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={2000} /></Field>
      <div className="flex justify-end"><SubmitButton busy={busy}>Registrar contrato</SubmitButton></div>
    </form>
  );
}

function EditContractForm({ contract, advisors, busy, run, onUpdate }: {
  contract: RentalContract;
  advisors: Advisor[];
  busy: boolean;
  run: RunAction;
  onUpdate: (contractId: string, input: UpdateRentalInput) => Promise<void>;
}) {
  const [tenantName, setTenantName] = useState(contract.tenantName);
  const [tenantPhone, setTenantPhone] = useState(contract.tenantPhone);
  const [tenantEmail, setTenantEmail] = useState(contract.tenantEmail ?? "");
  const [advisorUserId, setAdvisorUserId] = useState(contract.advisorId);
  const [paymentDay, setPaymentDay] = useState(String(contract.paymentDay));
  const [notes, setNotes] = useState(contract.notes ?? "");
  function submit(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      if (!tenantName.trim()) throw new Error("El nombre del inquilino es obligatorio");
      await onUpdate(contract.id, {
        tenantName: tenantName.trim(),
        tenantPhone: tenantPhone.trim() || null,
        tenantEmail: tenantEmail.trim() || null,
        tenantContactId: contract.tenantContactId,
        advisorUserId,
        paymentDay: Number(paymentDay),
        notes: notes.trim() || null,
      });
    });
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nombre del inquilino"><input aria-label="Nombre del inquilino" className={inputClass} value={tenantName} onChange={(event) => setTenantName(event.target.value)} required /></Field>
        <Field label="Teléfono"><input aria-label="Teléfono del inquilino" className={inputClass} value={tenantPhone} onChange={(event) => setTenantPhone(event.target.value)} /></Field>
        <Field label="Correo"><input aria-label="Correo del inquilino" className={inputClass} type="email" value={tenantEmail} onChange={(event) => setTenantEmail(event.target.value)} /></Field>
        <Field label="Asesor responsable"><select aria-label="Asesor responsable" className={inputClass} value={advisorUserId} onChange={(event) => setAdvisorUserId(event.target.value)}>{advisors.filter((advisor) => advisor.active || advisor.id === contract.advisorId).map((advisor) => <option key={advisor.id} value={advisor.id} disabled={!advisor.active}>{advisor.name}{!advisor.active ? " (suspendido)" : ""}</option>)}</select></Field>
        <Field label="Día de pago"><input aria-label="Día de pago" className={inputClass} type="number" min={1} max={31} value={paymentDay} onChange={(event) => setPaymentDay(event.target.value)} required /></Field>
      </div>
      <Field label="Notas"><textarea aria-label="Notas del contrato" className={`${inputClass} h-20 py-2`} value={notes} onChange={(event) => setNotes(event.target.value)} /></Field>
      <div className="flex justify-end"><SubmitButton busy={busy}>Guardar cambios</SubmitButton></div>
    </form>
  );
}

function IssueChargeForm({ contract, busy, run, onIssue }: {
  contract: RentalContract;
  busy: boolean;
  run: RunAction;
  onIssue: (contractId: string, periodKey: string) => Promise<void>;
}) {
  const [period, setPeriod] = useState(todayIso().slice(0, 7));
  function submit(event: FormEvent) {
    event.preventDefault();
    void run(async () => onIssue(contract.id, period));
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      <p className="text-sm text-text-2">Se emite un único cobro por periodo. Si ya existe, el servidor retorna el mismo cargo sin duplicarlo.</p>
      <Field label="Periodo a cobrar"><input aria-label="Periodo a cobrar" className={inputClass} type="month" value={period} onChange={(event) => setPeriod(event.target.value)} required /></Field>
      <div className="flex justify-end"><SubmitButton busy={busy}>Emitir cobro</SubmitButton></div>
    </form>
  );
}

function AdjustRentForm({ contract, busy, run, onAdjust }: {
  contract: RentalContract;
  busy: boolean;
  run: RunAction;
  onAdjust: (contractId: string, newMonthlyCents: number, effectiveDate: string) => Promise<void>;
}) {
  const [rent, setRent] = useState(centsToInput(contract.monthlyRentCents));
  const [effectiveDate, setEffectiveDate] = useState(dateWithinContract(contract));
  function submit(event: FormEvent) {
    event.preventDefault();
    void run(async () => onAdjust(contract.id, moneyToCents(rent), effectiveDate));
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      <p className="text-sm text-text-2">El ajuste se calcula por días calendario desde la fecha efectiva. Una disminución genera un crédito con signo negativo.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={`Nueva renta mensual (${contract.currency})`}><input aria-label="Nueva renta mensual" className={inputClass} inputMode="decimal" value={rent} onChange={(event) => setRent(event.target.value)} required /></Field>
        <Field label="Fecha efectiva"><input aria-label="Fecha efectiva del ajuste" className={inputClass} type="date" min={contract.startDate} max={contract.endDate} value={effectiveDate} onChange={(event) => setEffectiveDate(event.target.value)} required /></Field>
      </div>
      <div className="flex justify-end"><SubmitButton busy={busy}>Aplicar ajuste</SubmitButton></div>
    </form>
  );
}

function PaymentForm({ charge, busy, run, onPay }: {
  charge: RentPayment;
  busy: boolean;
  run: RunAction;
  onPay: (chargeId: string, input: { amountCents: number; method: RentalPaymentMethod; reference: string | null }) => Promise<void>;
}) {
  const [amount, setAmount] = useState(centsToInput(charge.balanceCents));
  const [method, setMethod] = useState<RentalPaymentMethod>("spei");
  const [reference, setReference] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      const amountCents = moneyToCents(amount);
      if (amountCents > charge.balanceCents) throw new Error("El pago supera el saldo disponible del cobro");
      await onPay(charge.id, { amountCents, method, reference: reference.trim() || null });
    });
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="rounded-lg border border-border bg-panel p-3 text-sm">
        <div className="flex justify-between gap-3"><span className="text-text-3">Saldo disponible</span><strong className="text-danger-text tabular-nums">{formatMoney(charge.balanceCents, charge.currency)}</strong></div>
        <div className="mt-1 flex justify-between"><span className="text-text-3">Cobro</span><span>{chargeKindLabel(charge.kind)} · {charge.period}</span></div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={`Importe del pago (${charge.currency})`}><input aria-label="Importe del pago" className={inputClass} inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} required /></Field>
        <Field label="Método"><select aria-label="Método de pago" className={inputClass} value={method} onChange={(event) => setMethod(event.target.value as RentalPaymentMethod)}>{(["spei", "efectivo", "tarjeta", "cheque", "otro"] as const).map((value) => <option key={value} value={value}>{paymentMethodLabel(value)}</option>)}</select></Field>
      </div>
      <Field label="Referencia (opcional)"><input aria-label="Referencia del pago" className={inputClass} value={reference} onChange={(event) => setReference(event.target.value)} maxLength={255} /></Field>
      <div className="flex justify-end"><SubmitButton busy={busy}>Confirmar pago</SubmitButton></div>
    </form>
  );
}

function CreditForm({ detail, busy, run, onApply }: {
  detail: RentalContractDetail;
  busy: boolean;
  run: RunAction;
  onApply: (sourceChargeId: string, targetChargeId: string, amountCents: number) => Promise<void>;
}) {
  const sources = detail.charges.filter((charge) => charge.availableCreditCents > 0 || charge.depositHeldCents > 0);
  const targets = detail.charges.filter((charge) => charge.balanceCents > 0 && (charge.kind === "mensual" || (charge.kind === "ajuste" && charge.amountCents > 0)) && charge.status !== "Cancelado");
  const [sourceId, setSourceId] = useState(sources[0]?.id ?? "");
  const [targetId, setTargetId] = useState(targets[0]?.id ?? "");
  const source = sources.find((charge) => charge.id === sourceId);
  const target = targets.find((charge) => charge.id === targetId);
  const available = source ? Math.max(source.availableCreditCents, source.depositHeldCents) : 0;
  const maximum = Math.min(available, target?.balanceCents ?? 0);
  const [amount, setAmount] = useState(maximum > 0 ? centsToInput(maximum) : "");
  useEffect(() => {
    if (!sources.some((charge) => charge.id === sourceId)) setSourceId(sources[0]?.id ?? "");
    if (!targets.some((charge) => charge.id === targetId)) setTargetId(targets[0]?.id ?? "");
  }, [sources, sourceId, targets, targetId]);
  useEffect(() => {
    const nextMaximum = Math.min(available, target?.balanceCents ?? 0);
    setAmount(nextMaximum > 0 ? centsToInput(nextMaximum) : "");
  }, [available, target?.balanceCents]);
  function submit(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      if (!source || !target) throw new Error("Selecciona un crédito disponible y un cobro destino");
      if (source.id === target.id) throw new Error("El crédito y el destino deben ser diferentes");
      await onApply(source.id, target.id, moneyToCents(amount));
    });
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      {sources.length === 0 || targets.length === 0 ? <FormError message="No hay un crédito disponible y un adeudo compatible en este contrato." /> : null}
      <Field label="Crédito o depósito disponible">
        <select aria-label="Crédito disponible" className={inputClass} value={sourceId} onChange={(event) => setSourceId(event.target.value)} required>
          {sources.map((charge) => <option key={charge.id} value={charge.id}>{chargeKindLabel(charge.kind)} · {charge.period} · {formatMoney(Math.max(charge.availableCreditCents, charge.depositHeldCents), charge.currency)}</option>)}
        </select>
      </Field>
      <Field label="Cobro destino">
        <select aria-label="Cobro destino" className={inputClass} value={targetId} onChange={(event) => setTargetId(event.target.value)} required>
          {targets.map((charge) => <option key={charge.id} value={charge.id}>{chargeKindLabel(charge.kind)} · {charge.period} · saldo {formatMoney(charge.balanceCents, charge.currency)}</option>)}
        </select>
      </Field>
      <Field label={`Importe a aplicar (${detail.contract.currency})`}><input aria-label="Importe del crédito aplicado" className={inputClass} inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} required /></Field>
      <div className="flex justify-end"><SubmitButton busy={busy}>Aplicar crédito</SubmitButton></div>
    </form>
  );
}

function RefundForm({ charge, busy, run, onRefund }: {
  charge: RentPayment;
  busy: boolean;
  run: RunAction;
  onRefund: (chargeId: string, input: { amountCents: number; method: RentalPaymentMethod; reference: string | null; reason: string }) => Promise<void>;
}) {
  const [amount, setAmount] = useState(centsToInput(charge.depositHeldCents));
  const [method, setMethod] = useState<RentalPaymentMethod>("spei");
  const [reference, setReference] = useState("");
  const [reason, setReason] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      if (!reason.trim()) throw new Error("Indica el motivo del reembolso");
      await onRefund(charge.id, { amountCents: moneyToCents(amount), method, reference: reference.trim() || null, reason: reason.trim() });
    });
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      <p className="text-sm text-text-2">Depósito retenido: <strong>{formatMoney(charge.depositHeldCents, charge.currency)}</strong>. El reembolso es una salida de efectivo, no un ingreso.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={`Importe (${charge.currency})`}><input aria-label="Importe del reembolso" className={inputClass} inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} required /></Field>
        <Field label="Método"><select aria-label="Método de reembolso" className={inputClass} value={method} onChange={(event) => setMethod(event.target.value as RentalPaymentMethod)}>{(["spei", "efectivo", "tarjeta", "cheque", "otro"] as const).map((value) => <option key={value} value={value}>{paymentMethodLabel(value)}</option>)}</select></Field>
      </div>
      <Field label="Referencia"><input aria-label="Referencia del reembolso" className={inputClass} value={reference} onChange={(event) => setReference(event.target.value)} /></Field>
      <Field label="Motivo"><textarea aria-label="Motivo del reembolso" className={`${inputClass} h-20 py-2`} value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} required /></Field>
      <div className="flex justify-end"><SubmitButton busy={busy}>Confirmar reembolso</SubmitButton></div>
    </form>
  );
}

function RenewForm({ contract, advisors, busy, run, onRenew }: {
  contract: RentalContract;
  advisors: Advisor[];
  busy: boolean;
  run: RunAction;
  onRenew: RentalHandlers["onRenewRental"];
}) {
  const [endDate, setEndDate] = useState(addYear(contract.endDate));
  const [rent, setRent] = useState(centsToInput(contract.monthlyRentCents));
  const [deposit, setDeposit] = useState("0.00");
  const [paymentDay, setPaymentDay] = useState(String(contract.paymentDay));
  const [advisorUserId, setAdvisorUserId] = useState(contract.advisorId);
  const [notes, setNotes] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      if (endDate <= contract.endDate) throw new Error("La renovación debe terminar después del contrato actual");
      await onRenew(contract.id, {
        endDate,
        monthlyRentCents: moneyToCents(rent),
        depositCents: optionalCents(deposit),
        paymentDay: Number(paymentDay),
        advisorUserId,
        notes: notes.trim() || null,
      });
    });
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      <p className="text-sm text-text-2">El nuevo contrato inicia el <strong>{formatBusinessDate(addDay(contract.endDate))}</strong> y queda enlazado al anterior. El primer mes se prorratea.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nueva finalización"><input aria-label="Nueva finalización" className={inputClass} type="date" min={addDay(contract.endDate)} value={endDate} onChange={(event) => setEndDate(event.target.value)} required /></Field>
        <Field label={`Renta mensual (${contract.currency})`}><input aria-label="Renta de renovación" className={inputClass} inputMode="decimal" value={rent} onChange={(event) => setRent(event.target.value)} required /></Field>
        <Field label={`Depósito de renovación (${contract.currency})`}><input aria-label="Depósito de renovación" className={inputClass} inputMode="decimal" value={deposit} onChange={(event) => setDeposit(event.target.value)} /></Field>
        <Field label="Día de pago"><input aria-label="Día de pago de renovación" className={inputClass} type="number" min={1} max={31} value={paymentDay} onChange={(event) => setPaymentDay(event.target.value)} required /></Field>
        <Field label="Asesor responsable"><select aria-label="Asesor de renovación" className={inputClass} value={advisorUserId} onChange={(event) => setAdvisorUserId(event.target.value)}>{advisors.filter((advisor) => advisor.active || advisor.id === contract.advisorId).map((advisor) => <option key={advisor.id} value={advisor.id} disabled={!advisor.active}>{advisor.name}{!advisor.active ? " (suspendido)" : ""}</option>)}</select></Field>
      </div>
      <Field label="Notas"><textarea aria-label="Notas de renovación" className={`${inputClass} h-20 py-2`} value={notes} onChange={(event) => setNotes(event.target.value)} /></Field>
      <div className="flex justify-end"><SubmitButton busy={busy}>Renovar contrato</SubmitButton></div>
    </form>
  );
}

function TerminateForm({ contract, busy, run, onTerminate }: {
  contract: RentalContract;
  busy: boolean;
  run: RunAction;
  onTerminate: (contractId: string, terminatedOn: string, reason: string) => Promise<void>;
}) {
  const [terminatedOn, setTerminatedOn] = useState(dateWithinContract(contract));
  const [reason, setReason] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      if (!reason.trim()) throw new Error("Indica el motivo de la terminación");
      await onTerminate(contract.id, terminatedOn, reason.trim());
    });
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="rounded-lg border border-danger-soft bg-danger-tint p-3 text-xs text-danger-text">Se calculará el ajuste final, se cancelarán o convertirán en crédito los cobros futuros y se liberará la publicación sólo si no existe otro contrato activo.</div>
      <Field label="Fecha de terminación"><input aria-label="Fecha de terminación" className={inputClass} type="date" min={contract.startDate} max={contract.endDate} value={terminatedOn} onChange={(event) => setTerminatedOn(event.target.value)} required /></Field>
      <Field label="Motivo"><textarea aria-label="Motivo de terminación" className={`${inputClass} h-24 py-2`} value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} required /></Field>
      <div className="flex justify-end"><SubmitButton busy={busy}>Terminar contrato</SubmitButton></div>
    </form>
  );
}

type RentalHandlers = {
  onRenewRental: (
    contractId: string,
    input: { endDate: string; monthlyRentCents: number; depositCents: number; paymentDay: number; advisorUserId: string; notes: string | null },
  ) => Promise<void>;
};

const EVENT_LABELS: Record<string, string> = {
  creado: "Contrato creado",
  contrato_actualizado: "Contrato actualizado",
  renta_actualizada: "Renta actualizada",
  credito_aplicado: "Crédito aplicado",
  deposito_reembolsado: "Depósito reembolsado",
  renovado: "Contrato renovado",
  terminacion: "Contrato terminado",
};

function ContractDetail({ detail, loading, error, isAdmin, busyChargeId, onClose, onEdit, onIssue, onAdjust, onPay, onCredit, onRefund, onRenew, onTerminate }: {
  detail: RentalContractDetail | null;
  loading: boolean;
  error: string | null;
  isAdmin: boolean;
  busyChargeId: string | null;
  onClose: () => void;
  onEdit: (contract: RentalContract) => void;
  onIssue: (contract: RentalContract) => void;
  onAdjust: (contract: RentalContract) => void;
  onPay: (charge: RentPayment) => void;
  onCredit: (contractId: string) => void;
  onRefund: (charge: RentPayment) => void;
  onRenew: (contract: RentalContract) => void;
  onTerminate: (contract: RentalContract) => void;
}) {
  if (loading) return <Drawer open onClose={onClose} title="Cargando contrato"><LoadingState rows={6} /></Drawer>;
  if (error || !detail) return (
    <Drawer open onClose={onClose} title="No se pudo abrir el contrato"><FormError message={error ?? "Contrato no disponible"} /></Drawer>
  );
  const { contract, charges, payments, events, applications, refunds } = detail;
  const canManage = ["Vigente", "Por vencer", "Vencido"].includes(contract.status);
  return (
    <Drawer open onClose={onClose} title={contract.tenantName} subtitle={`${contract.id} · ${formatMoney(contract.monthlyRentCents, contract.currency)} al mes`}>
      <div className="space-y-6">
        <section className="rounded-xl border border-border bg-subtle p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><p className="text-xs text-text-3">Estado del contrato</p><div className="mt-1"><StatusBadge status={contract.status} size="md" /></div></div>
            <div className="text-right text-xs text-text-2">
              <p>{formatBusinessDate(contract.startDate)} — {formatBusinessDate(contract.endDate)}</p>
              <p className="mt-1">Día de pago {contract.paymentDay} · Depósito {formatMoney(contract.depositCents, contract.currency)}</p>
            </div>
          </div>
          {isAdmin ? (
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" className={secondaryButtonClass} onClick={() => onEdit(contract)}><Pencil className="h-3.5 w-3.5" />Editar</button>
              {canManage ? <><button type="button" className={secondaryButtonClass} onClick={() => onIssue(contract)}><FilePlus2 className="h-3.5 w-3.5" />Emitir cobro</button><button type="button" className={secondaryButtonClass} onClick={() => onAdjust(contract)}><CircleDollarSign className="h-3.5 w-3.5" />Ajustar renta</button><button type="button" className={secondaryButtonClass} onClick={() => onCredit(contract.id)}><ArrowRight className="h-3.5 w-3.5" />Aplicar crédito</button><button type="button" className={secondaryButtonClass} onClick={() => onRenew(contract)}><RefreshCw className="h-3.5 w-3.5" />Renovar</button><button type="button" className={dangerButtonClass} onClick={() => onTerminate(contract)}><RotateCcw className="h-3.5 w-3.5" />Terminar</button></> : null}
            </div>
          ) : null}
        </section>

        <section>
          <div className="mb-3 flex items-center justify-between"><h3 className="text-sm font-semibold text-foreground">Cobros y saldos</h3><span className="text-xs text-text-3">{charges.length} registros</span></div>
          <div className="space-y-3">
            {charges.map((charge) => {
              const payable = charge.balanceCents > 0 && !["Crédito", "Aplicado", "Cancelado", "Reembolsado", "Pagado"].includes(charge.status);
              return (
                <article key={charge.id} className="rounded-xl border border-border bg-subtle p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div><p className="text-sm font-semibold text-foreground">{chargeKindLabel(charge.kind)} · {charge.period}</p><p className="mt-0.5 text-xs text-text-3">Vence {formatBusinessDate(charge.dueDate)}{charge.prorationDays ? ` · ${charge.prorationDays}/${charge.prorationTotalDays} días` : ""}</p></div>
                    <StatusBadge status={charge.status} />
                  </div>
                  <div className="mt-4 grid grid-cols-2 gap-3 rounded-lg border border-border bg-card p-3 text-xs sm:grid-cols-4">
                    <div><span className="block text-text-3">Importe</span><strong className="mt-1 block font-semibold text-foreground tabular-nums">{formatMoney(charge.amountCents, charge.currency)}</strong></div>
                    <div><span className="block text-text-3">Pagado</span><strong className="mt-1 block font-semibold text-success-text tabular-nums">+{formatMoney(charge.paidCents, charge.currency)}</strong></div>
                    <div><span className="block text-text-3">Aplicado</span><strong className="mt-1 block font-semibold text-info-text tabular-nums">{formatMoney(charge.appliedCents, charge.currency)}</strong></div>
                    <div><span className="block text-text-3">Saldo</span><strong className={`mt-1 block font-semibold tabular-nums ${charge.balanceCents > 0 ? "text-danger-text" : "text-success-text"}`}>{charge.balanceCents > 0 ? "−" : ""}{formatMoney(charge.balanceCents, charge.currency)}</strong></div>
                  </div>
                  {charge.kind === "deposito" ? <p className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs text-text-3">Depósito retenido: <strong className="text-foreground">{formatMoney(charge.depositHeldCents, charge.currency)}</strong> · Reembolsado: <strong className="text-danger-text">−{formatMoney(charge.refundedCents, charge.currency)}</strong></p> : null}
                  {charge.availableCreditCents > 0 ? <p className="mt-2 inline-flex rounded-md border border-info-soft bg-info-tint px-2 py-1 text-xs font-medium text-info-text">Crédito disponible: {formatMoney(charge.availableCreditCents, charge.currency)}</p> : null}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {payable ? <button type="button" className={secondaryButtonClass} disabled={busyChargeId === charge.id} onClick={() => onPay(charge)}>{busyChargeId === charge.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wallet className="h-3.5 w-3.5" />}Registrar pago</button> : null}
                    {isAdmin && charge.depositHeldCents > 0 ? <button type="button" className={secondaryButtonClass} onClick={() => onRefund(charge)}><ReceiptText className="h-3.5 w-3.5" />Reembolsar depósito</button> : null}
                  </div>
                </article>
              );
            })}
            {charges.length === 0 ? <p className="rounded-lg border border-dashed border-border-strong bg-subtle p-6 text-center text-sm text-text-3">Sin cobros emitidos.</p> : null}
          </div>
        </section>

        <section>
          <h3 className="mb-3 text-sm font-semibold text-foreground">Pagos recibidos</h3>
          <div className="space-y-2">
            {payments.map((payment) => <div key={payment.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-success-soft bg-success-tint px-3 py-2.5 text-xs"><div><strong className="text-success-text tabular-nums">+{formatMoney(payment.amountCents, payment.currency)}</strong><span className="ml-2 text-text-2">{paymentMethodLabel(payment.method)}</span></div><span className="text-text-3">{formatBusinessDate(payment.paidAt)}</span></div>)}
            {payments.length === 0 ? <p className="text-xs text-text-3">Aún no hay pagos en efectivo registrados.</p> : null}
          </div>
        </section>

        {(applications.length > 0 || refunds.length > 0) ? (
          <section>
            <h3 className="mb-3 text-sm font-semibold text-foreground">Créditos y reembolsos</h3>
            <div className="space-y-2 text-xs">
              {applications.map((item) => <div key={item.id} className="rounded-lg border border-info-soft bg-info-tint px-3 py-2 text-info-text">Crédito aplicado: <strong>{formatMoney(item.amountCents, item.currency)}</strong> · {formatBusinessDate(item.createdAt)}</div>)}
              {refunds.map((item) => <div key={item.id} className="rounded-lg border border-danger-soft bg-danger-tint px-3 py-2 text-danger-text">Reembolso: <strong>−{formatMoney(item.amountCents, item.currency)}</strong> · {item.reason}</div>)}
            </div>
          </section>
        ) : null}

        <section>
          <h3 className="mb-3 text-sm font-semibold text-foreground">Bitácora del contrato</h3>
          <div className="space-y-3">
            {events.map((event) => <div key={event.id} className="flex gap-3"><div className="mt-1 h-2 w-2 shrink-0 rounded-full bg-primary ring-4 ring-primary-tint" /><div><p className="text-xs font-semibold text-foreground">{EVENT_LABELS[event.eventType] ?? event.eventType}</p><p className="text-[11px] text-text-3">{formatBusinessDate(event.createdAt)}{event.effectiveDate ? ` · Efectivo ${formatBusinessDate(event.effectiveDate)}` : ""}</p></div></div>)}
          </div>
        </section>
        {contract.notes ? <section><h3 className="mb-2 text-sm font-semibold">Notas</h3><p className="whitespace-pre-wrap text-xs text-text-2">{contract.notes}</p></section> : null}
      </div>
    </Drawer>
  );
}

function modalTitle(state: ModalState): string {
  return {
    create: "Registrar contrato de renta",
    edit: "Editar contrato",
    issue: "Emitir cobro mensual",
    adjust: "Ajustar renta con prorrateo",
    payment: "Registrar pago confirmado",
    credit: "Aplicar crédito a un adeudo",
    refund: "Reembolsar depósito",
    renew: "Renovar contrato",
    terminate: "Terminar contrato",
  }[state.type];
}

export const RentalsView: React.FC = () => {
  const {
    contracts,
    charges,
    properties,
    advisors,
    activeRole,
    activeAdvisorId,
    rentasLoading,
    rentasError,
    refreshRentas,
    loadRentalDetail,
    onCreateRental,
    onUpdateRental,
    onIssueRentalCharge,
    onAdjustRentalRent,
    onPayRentalCharge,
    onApplyRentalCredit,
    onRefundRentalDeposit,
    onRenewRental,
    onTerminateRental,
  } = useInmobiliaria();
  const isAdmin = activeRole === "administrador";
  const [tab, setTab] = useState<"contratos" | "cobranza">("contratos");
  const [search, setSearch] = useState("");
  const [selectedContractId, setSelectedContractId] = useState<string | null>(null);
  const [detail, setDetail] = useState<RentalContractDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [modal, setModal] = useState<ModalState | null>(null);
  const [modalBusy, setModalBusy] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const contractById = useMemo(() => new Map(contracts.map((contract) => [contract.id, contract])), [contracts]);
  const filteredContracts = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return contracts;
    return contracts.filter((contract) => {
      const property = properties.find((item) => item.id === contract.propertyId);
      return [contract.tenantName, contract.id, property?.title, property?.city].some((value) => value?.toLowerCase().includes(query));
    });
  }, [contracts, properties, search]);
  const filteredCharges = useMemo(() => {
    const ids = new Set(filteredContracts.map((contract) => contract.id));
    return charges.filter((charge) => ids.has(charge.contractId));
  }, [charges, filteredContracts]);

  const totals = useMemo(() => {
    const result = {
      contracted: { MXN: 0, USD: 0 } as Record<Currency, number>,
      received: { MXN: 0, USD: 0 } as Record<Currency, number>,
      pending: { MXN: 0, USD: 0 } as Record<Currency, number>,
      overdue: { MXN: 0, USD: 0 } as Record<Currency, number>,
    };
    for (const contract of contracts) {
      if (["Vigente", "Por vencer", "Vencido"].includes(contract.status)) result.contracted[contract.currency] += contract.monthlyRentCents;
    }
    for (const charge of charges) {
      result.received[charge.currency] += charge.paidCents;
      if (charge.balanceCents > 0 && ["Pendiente", "Parcial"].includes(charge.status)) result.pending[charge.currency] += charge.balanceCents;
      if (charge.status === "Atrasado") result.overdue[charge.currency] += Math.max(0, charge.balanceCents);
    }
    return result;
  }, [charges, contracts]);

  async function openDetail(contractId: string) {
    setSelectedContractId(contractId);
    setDetail(null);
    setDetailError(null);
    setDetailLoading(true);
    try {
      setDetail(await loadRentalDetail(contractId));
    } catch (error) {
      setDetailError(error instanceof Error ? error.message : "No se pudo cargar el contrato");
    } finally {
      setDetailLoading(false);
    }
  }

  async function refreshDetail() {
    if (!selectedContractId) return;
    try {
      setDetail(await loadRentalDetail(selectedContractId));
    } catch (error) {
      setDetailError(error instanceof Error ? error.message : "No se pudo actualizar el detalle");
    }
  }

  function openModal(state: ModalState) {
    setModalError(null);
    setModal(state);
  }

  async function runModalAction(action: () => Promise<void>) {
    setModalBusy(true);
    setModalError(null);
    try {
      await action();
      setModal(null);
      await refreshRentas();
      await refreshDetail();
    } catch (error) {
      setModalError(error instanceof Error ? error.message : "No se pudo completar la operación");
    } finally {
      setModalBusy(false);
    }
  }

  const contractColumns: ColumnDef<RentalContract>[] = [
    {
      key: "property", header: "Propiedad", render: (contract) => {
        const property = properties.find((item) => item.id === contract.propertyId);
        return <div><p className="text-xs font-semibold text-foreground">{property?.title ?? "Inmueble"}</p><p className="text-[11px] text-text-3">{property?.neighborhood}, {property?.city}</p></div>;
      },
    },
    { key: "tenant", header: "Inquilino", render: (contract) => <div><p className="text-xs font-medium">{contract.tenantName}</p><p className="text-[11px] text-text-3">{contract.tenantPhone || "Sin teléfono"}</p></div> },
    { key: "term", header: "Vigencia", render: (contract) => <span className="text-xs tabular-nums">{formatBusinessDate(contract.startDate)} — {formatBusinessDate(contract.endDate)}</span> },
    { key: "rent", header: "Renta mensual", align: "right", render: (contract) => <span className="text-xs font-bold tabular-nums">{formatMoney(contract.monthlyRentCents, contract.currency)}</span> },
    { key: "status", header: "Estado", render: (contract) => <StatusBadge status={contract.status} /> },
    { key: "detail", header: "Detalle", align: "right", render: (contract) => <button type="button" aria-label={`Ver contrato de ${contract.tenantName}`} className={secondaryButtonClass} onClick={() => void openDetail(contract.id)}>Ver<ChevronRight className="h-3.5 w-3.5" /></button> },
  ];

  const chargeColumns: ColumnDef<RentPayment>[] = [
    {
      key: "contract", header: "Propiedad e inquilino", render: (charge) => {
        const contract = contractById.get(charge.contractId);
        const property = properties.find((item) => item.id === contract?.propertyId);
        return <div><p className="text-xs font-semibold text-foreground">{property?.title ?? "Inmueble"}</p><p className="text-[11px] text-text-3">{contract?.tenantName}</p></div>;
      },
    },
    { key: "kind", header: "Concepto", render: (charge) => <div><p className="text-xs font-medium">{chargeKindLabel(charge.kind)}</p><p className="text-[11px] text-text-3">{charge.period}</p></div> },
    { key: "due", header: "Vencimiento", render: (charge) => <span className="text-xs">{formatBusinessDate(charge.dueDate)}</span> },
    { key: "amount", header: "Importe", align: "right", render: (charge) => <span className="text-xs font-bold tabular-nums">{formatMoney(charge.amountCents, charge.currency)}</span> },
    { key: "paid", header: "Pagado / aplicado", align: "right", render: (charge) => <span className="text-xs font-semibold text-success-text tabular-nums">+{formatMoney(charge.paidCents + charge.appliedCents, charge.currency)}</span> },
    { key: "balance", header: "Saldo", align: "right", render: (charge) => <span className={`text-xs font-bold tabular-nums ${charge.balanceCents > 0 ? "text-danger-text" : "text-success-text"}`}>{charge.balanceCents > 0 ? "−" : ""}{formatMoney(charge.balanceCents, charge.currency)}</span> },
    { key: "status", header: "Estado", render: (charge) => <StatusBadge status={charge.status} /> },
    {
      key: "action", header: "Cobranza", align: "right", render: (charge) => {
        const payable = charge.balanceCents > 0 && !["Crédito", "Aplicado", "Cancelado", "Reembolsado", "Pagado"].includes(charge.status);
        return payable ? <button type="button" aria-label={`Registrar pago de ${charge.period}`} className={secondaryButtonClass} onClick={() => openModal({ type: "payment", charge })}><Wallet className="h-3.5 w-3.5" />Cobrar</button> : <button type="button" aria-label={`Ver contrato del cobro ${charge.period}`} className={secondaryButtonClass} onClick={() => void openDetail(charge.contractId)}>Ver</button>;
      },
    },
  ];

  const activeContracts = contracts.filter((contract) => ["Vigente", "Por vencer", "Vencido"].includes(contract.status));
  const expiring = contracts.filter((contract) => contract.status === "Por vencer").length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="kicker">Resumen financiero</p>
          <p className="mt-1 text-xs text-text-3">Contratos, saldos e historial confirmados por el servidor.</p>
        </div>
        <div className="flex flex-wrap gap-2"><button type="button" className={secondaryButtonClass} onClick={() => void refreshRentas()} disabled={rentasLoading}><RefreshCw className={`h-4 w-4 ${rentasLoading ? "animate-spin" : ""}`} />Actualizar</button>{isAdmin ? <button type="button" className={primaryButtonClass} onClick={() => openModal({ type: "create" })}><Plus className="h-4 w-4" />Registrar contrato</button> : null}</div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard title="Renta mensual contratada" icon={<Wallet className="h-4 w-4 text-primary-text" />} values={totals.contracted} subtitle={`${activeContracts.length} contratos activos · ${expiring} por vencer`} />
        <KpiCard title="Pagos recibidos" icon={<CheckCircle2 className="h-4 w-4 text-success-text" />} values={totals.received} subtitle="Efectivo confirmado, sin sumar créditos" tone="positive" />
        <KpiCard title="Saldos pendientes" icon={<Clock3 className="h-4 w-4 text-warning-text" />} values={totals.pending} subtitle="Incluye pagos parciales dentro de plazo" tone="warning" />
        <KpiCard title="Saldos atrasados" icon={<AlertCircle className="h-4 w-4 text-danger-text" />} values={totals.overdue} subtitle="Cobros vencidos con saldo pendiente" tone="danger" />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs activeTab={tab} onChange={setTab} tabs={[{ id: "contratos", label: "Contratos", count: contracts.length }, { id: "cobranza", label: "Cobranza", count: charges.length }]} />
        <SearchInput value={search} onChange={setSearch} ariaLabel="Buscar contratos o cobros" placeholder="Buscar inquilino o propiedad…" className="w-full sm:w-72" />
      </div>

      {rentasLoading ? <LoadingState rows={6} /> : rentasError ? (
        <div className="ui-empty items-start text-left"><FormError message={rentasError} /><button type="button" className={secondaryButtonClass} onClick={() => void refreshRentas()}><RefreshCw className="h-4 w-4" />Reintentar carga</button></div>
      ) : tab === "contratos" ? (
        <DataTable columns={contractColumns} rows={filteredContracts} keyExtractor={(contract) => contract.id} emptyMessage="No hay contratos que coincidan con la búsqueda." />
      ) : (
        <DataTable columns={chargeColumns} rows={filteredCharges} keyExtractor={(charge) => charge.id} emptyMessage="No hay cobros emitidos para estos contratos." />
      )}

      {selectedContractId ? <ContractDetail
        detail={detail}
        loading={detailLoading}
        error={detailError}
        isAdmin={isAdmin}
        busyChargeId={modalBusy && modal?.type === "payment" ? modal.charge.id : null}
        onClose={() => setSelectedContractId(null)}
        onEdit={(contract) => openModal({ type: "edit", contract })}
        onIssue={(contract) => openModal({ type: "issue", contract })}
        onAdjust={(contract) => openModal({ type: "adjust", contract })}
        onPay={(charge) => openModal({ type: "payment", charge })}
        onCredit={(contractId) => openModal({ type: "credit", contractId })}
        onRefund={(charge) => openModal({ type: "refund", charge })}
        onRenew={(contract) => openModal({ type: "renew", contract })}
        onTerminate={(contract) => openModal({ type: "terminate", contract })}
      /> : null}

      <Modal open={Boolean(modal)} onClose={() => { if (!modalBusy) setModal(null); }} title={modal ? modalTitle(modal) : "Rentas"} subtitle="Los cambios sólo se confirman después de la respuesta de PostgreSQL." size="lg">
        <FormError message={modalError} />
        {modal?.type === "create" ? <CreateContractForm properties={properties} advisors={advisors} activeAdvisorId={activeAdvisorId} busy={modalBusy} run={runModalAction} onCreate={onCreateRental} /> : null}
        {modal?.type === "edit" ? <EditContractForm contract={modal.contract} advisors={advisors} busy={modalBusy} run={runModalAction} onUpdate={onUpdateRental} /> : null}
        {modal?.type === "issue" ? <IssueChargeForm contract={modal.contract} busy={modalBusy} run={runModalAction} onIssue={onIssueRentalCharge} /> : null}
        {modal?.type === "adjust" ? <AdjustRentForm contract={modal.contract} busy={modalBusy} run={runModalAction} onAdjust={onAdjustRentalRent} /> : null}
        {modal?.type === "payment" ? <PaymentForm charge={modal.charge} busy={modalBusy} run={runModalAction} onPay={onPayRentalCharge} /> : null}
        {modal?.type === "credit" && detail ? <CreditForm detail={detail} busy={modalBusy} run={runModalAction} onApply={onApplyRentalCredit} /> : null}
        {modal?.type === "refund" ? <RefundForm charge={modal.charge} busy={modalBusy} run={runModalAction} onRefund={onRefundRentalDeposit} /> : null}
        {modal?.type === "renew" ? <RenewForm contract={modal.contract} advisors={advisors} busy={modalBusy} run={runModalAction} onRenew={onRenewRental} /> : null}
        {modal?.type === "terminate" ? <TerminateForm contract={modal.contract} busy={modalBusy} run={runModalAction} onTerminate={onTerminateRental} /> : null}
      </Modal>
    </div>
  );
};
