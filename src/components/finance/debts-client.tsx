"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { LoadError } from "@/components/load-error";

type Debt = {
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
  paymentsMade: number;
  status: string;
  paidAmount: number;
  isOverdue: boolean;
  notes: string | null;
};

const STATUS_LABEL: Record<string, string> = {
  pendiente: "Pendiente",
  pagada_parcial: "Pagada parcialmente",
  pagada: "Pagada",
  vencida: "Vencida",
  cancelada: "Cancelada",
};

export function money(cents: number, currency = "MXN"): string {
  return new Intl.NumberFormat("es-MX", { style: "currency", currency }).format(cents / 100);
}

export function DebtsClient() {
  const [debts, setDebts] = useState<Debt[]>([]);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState("");
  const [filters, setFilters] = useState({ creditor: "", status: "", frequency: "", from: "", to: "" });
  const [form, setForm] = useState({
    concept: "", creditor: "", originalAmount: "", paymentAmount: "",
    currency: "MXN", startDate: "", nextPaymentDate: "", dueDate: "",
    frequency: "monthly", customInterval: "", customIntervalUnit: "days",
    totalPayments: "", indefinite: true, paymentDay: "", notes: "",
  });
  const [payments, setPayments] = useState<Record<string, string>>({});

  const refetch = useCallback(async () => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
    const res = await fetch(`/api/debts?${params}`).catch(() => null);
    if (!res?.ok) { setFailed(true); return; }
    const data = await res.json() as { debts?: Debt[] };
    setDebts(data.debts ?? []);
    setFailed(false);
  }, [filters]);
  useEffect(() => { void refetch(); }, [refetch]);

  async function createDebt() {
    setError("");
    const cents = (value: string) => Math.round(Number(value) * 100);
    if (!form.concept.trim() || !form.creditor.trim() || cents(form.originalAmount) <= 0 || cents(form.paymentAmount) <= 0) {
      setError("Captura concepto, acreedor, importe original y abono.");
      return;
    }
    const res = await fetch("/api/debts", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...form,
        originalAmount: cents(form.originalAmount),
        paymentAmount: cents(form.paymentAmount),
        customInterval: form.customInterval ? Number(form.customInterval) : null,
        customIntervalUnit: form.customIntervalUnit as "days" | "weeks" | "months",
        totalPayments: form.totalPayments ? Number(form.totalPayments) : null,
        paymentDay: form.paymentDay ? Number(form.paymentDay) : null,
      }),
    }).catch(() => null);
    if (!res?.ok) {
      const data = await res?.json().catch(() => null) as { error?: { message?: string } } | null;
      setError(data?.error?.message ?? "No se pudo guardar la deuda.");
      return;
    }
    setForm({ ...form, concept: "", creditor: "", originalAmount: "", paymentAmount: "", notes: "" });
    await refetch();
  }

  async function pay(debt: Debt) {
    setError("");
    const amount = cents(payments[debt.id] ?? "");
    if (amount <= 0) { setError("Captura un monto de pago válido."); return; }
    const res = await fetch(`/api/debts/${debt.id}/payments`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({
        amount,
        method: "transferencia",
        requestId: crypto.randomUUID(),
      }),
    }).catch(() => null);
    if (!res?.ok) {
      const data = await res?.json().catch(() => null) as { error?: { message?: string } } | null;
      setError(data?.error?.message ?? "No se pudo registrar el pago.");
      return;
    }
    setPayments((current) => ({ ...current, [debt.id]: "" }));
    await refetch();
  }

  const groupedTotals = debts.reduce<Record<string, { pending: number; paid: number }>>((totals, debt) => {
    const group = totals[debt.currency] ?? { pending: 0, paid: 0 };
    group.pending += debt.remainingAmount;
    group.paid += debt.paidAmount;
    totals[debt.currency] = group;
    return totals;
  }, {});
  const totalsText = (key: "pending" | "paid") => Object.entries(groupedTotals)
    .map(([currency, amounts]) => money(amounts[key], currency))
    .join(" · ") || money(0);
  const overdue = debts.filter((debt) => debt.isOverdue).length;
  const upcoming = debts.filter((debt) => debt.nextPaymentDate).length;

  return <div className="space-y-4">
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Card><CardHeader className="pb-2"><CardTitle className="text-xs text-muted-foreground">Deuda pendiente</CardTitle></CardHeader><CardContent className="text-xl font-bold">{totalsText("pending")}</CardContent></Card>
      <Card><CardHeader className="pb-2"><CardTitle className="text-xs text-muted-foreground">Pagos realizados</CardTitle></CardHeader><CardContent className="text-xl font-bold">{totalsText("paid")}</CardContent></Card>
      <Card><CardHeader className="pb-2"><CardTitle className="text-xs text-muted-foreground">Deudas vencidas</CardTitle></CardHeader><CardContent className="text-xl font-bold">{overdue}</CardContent></Card>
      <Card><CardHeader className="pb-2"><CardTitle className="text-xs text-muted-foreground">Próximos vencimientos</CardTitle></CardHeader><CardContent className="text-xl font-bold">{upcoming}</CardContent></Card>
    </div>

    <Card>
      <CardHeader><CardTitle className="text-sm">Nueva deuda</CardTitle></CardHeader>
      <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Input aria-label="Concepto de la deuda" placeholder="Concepto" value={form.concept} onChange={(e) => setForm({ ...form, concept: e.target.value })} />
        <Input aria-label="Acreedor" placeholder="Acreedor" value={form.creditor} onChange={(e) => setForm({ ...form, creditor: e.target.value })} />
        <Input aria-label="Importe original" type="number" step="0.01" placeholder="Importe original" value={form.originalAmount} onChange={(e) => setForm({ ...form, originalAmount: e.target.value })} />
        <Input aria-label="Abono por periodo" type="number" step="0.01" placeholder="Abono por periodo" value={form.paymentAmount} onChange={(e) => setForm({ ...form, paymentAmount: e.target.value })} />
        <select aria-label="Moneda de la deuda" className="h-10 rounded-md border border-input bg-card px-3 text-sm" value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })}>
          <option value="MXN">MXN</option><option value="USD">USD</option>
        </select>
        <Input aria-label="Fecha de inicio" type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} />
        <Input aria-label="Próximo pago" type="date" value={form.nextPaymentDate} onChange={(e) => setForm({ ...form, nextPaymentDate: e.target.value })} />
        <Input aria-label="Vencimiento final" type="date" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} />
        <select aria-label="Frecuencia de pago" className="h-10 rounded-md border border-input bg-card px-3 text-sm" value={form.frequency} onChange={(e) => setForm({ ...form, frequency: e.target.value })}>
          <option value="once">Pago único</option><option value="weekly">Semanal</option><option value="biweekly">Quincenal</option><option value="monthly">Mensual</option><option value="annual">Anual</option><option value="custom">Personalizada</option>
        </select>
        {form.frequency === "custom" && <>
          <Input aria-label="Intervalo personalizado" type="number" min={1} placeholder="Intervalo" value={form.customInterval} onChange={(e) => setForm({ ...form, customInterval: e.target.value })} />
          <select aria-label="Unidad del intervalo" className="h-10 rounded-md border border-input bg-card px-3 text-sm" value={form.customIntervalUnit} onChange={(e) => setForm({ ...form, customIntervalUnit: e.target.value })}>
            <option value="days">Días</option><option value="weeks">Semanas</option><option value="months">Meses</option>
          </select>
        </>}
        <Input aria-label="Número de pagos" type="number" min={1} placeholder="Número de pagos" value={form.totalPayments} onChange={(e) => setForm({ ...form, totalPayments: e.target.value })} />
        <Input aria-label="Día específico de pago" type="number" min={1} max={31} placeholder="Día de pago" value={form.paymentDay} onChange={(e) => setForm({ ...form, paymentDay: e.target.value })} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.indefinite} onChange={(e) => setForm({ ...form, indefinite: e.target.checked })} /> Recurrencia indefinida</label>
        <Button onClick={() => void createDebt()}>Guardar deuda</Button>
      </CardContent>
    </Card>

    {error && <p role="alert" className="rounded-md border border-danger-soft bg-danger-tint p-3 text-sm text-danger-text">{error}</p>}
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
      <Input aria-label="Filtrar por acreedor" placeholder="Acreedor" value={filters.creditor} onChange={(e) => setFilters({ ...filters, creditor: e.target.value })} />
      <select aria-label="Filtrar por estado" className="h-10 rounded-md border border-input bg-card px-3 text-sm" value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })}>
        <option value="">Todos los estados</option>{Object.entries(STATUS_LABEL).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
      <select aria-label="Filtrar por frecuencia" className="h-10 rounded-md border border-input bg-card px-3 text-sm" value={filters.frequency} onChange={(e) => setFilters({ ...filters, frequency: e.target.value })}>
        <option value="">Todas las frecuencias</option><option value="once">Único</option><option value="weekly">Semanal</option><option value="biweekly">Quincenal</option><option value="monthly">Mensual</option><option value="annual">Anual</option><option value="custom">Personalizada</option>
      </select>
      <Input aria-label="Vencimiento desde" type="date" value={filters.from} onChange={(e) => setFilters({ ...filters, from: e.target.value })} />
      <Input aria-label="Vencimiento hasta" type="date" value={filters.to} onChange={(e) => setFilters({ ...filters, to: e.target.value })} />
    </div>
    {failed && debts.length === 0 ? <LoadError message="No se pudieron leer las deudas." onRetry={() => void refetch()} /> : debts.length === 0 ? (
      <p className="rounded-lg border p-6 text-center text-sm text-muted-foreground">Aún no hay deudas registradas.</p>
    ) : <div className="space-y-2">
      {debts.map((debt) => <Card key={debt.id}>
        <CardContent className="flex flex-wrap items-center gap-3 pt-4">
          <div className="min-w-[240px] flex-1">
            <p className="font-medium">{debt.concept}</p>
            <p className="text-xs text-muted-foreground">{debt.creditor} · {STATUS_LABEL[debt.status] ?? debt.status}{debt.isOverdue ? " · Vencida" : ""}</p>
            <p className="text-xs text-muted-foreground">Saldo {money(debt.remainingAmount, debt.currency)} · Abono {money(debt.paymentAmount, debt.currency)}{debt.nextPaymentDate ? ` · Próximo ${debt.nextPaymentDate}` : ""}</p>
          </div>
          <Input aria-label={`Pago de ${debt.concept}`} type="number" step="0.01" placeholder="Monto a pagar" className="w-40" value={payments[debt.id] ?? ""} onChange={(e) => setPayments((current) => ({ ...current, [debt.id]: e.target.value }))} />
          <Button size="sm" onClick={() => void pay(debt)} disabled={debt.status === "pagada" || debt.status === "cancelada"}>Registrar pago</Button>
        </CardContent>
      </Card>)}
    </div>}
  </div>;
}

function cents(value: string): number {
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0 ? Math.round(amount * 100) : 0;
}
