"use client";

import { Loading } from "@/components/ui/loading";
import { useRemembered } from "@/lib/remembered";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { DataFields } from "@/components/ui/data-fields";
import {
  CalendarClock,
  DollarSign,
  Minus,
  TrendingDown,
  TrendingUp,
  CheckCircle,
  Plus,
  Trash2,
} from "lucide-react";
import { AddButton } from "@/components/ui/add-button";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { zonedMonthBounds } from "@/lib/dates";
import { formatMoneyCents } from "@/lib/money";
import type { CurrencyTotals } from "@/lib/money-totals";
import { NewPaymentDialog } from "./new-payment-dialog";
import { NewExpenseDialog } from "./new-expense-dialog";
import { NewReceivable } from "./new-receivable";
import { PdfActions } from "@/components/pdf-actions";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import { ModuleSearch } from "@/components/module-search";
import { PhoneList, PhoneRow } from "@/components/phone-list";
import { useIsPhone } from "@/components/use-is-phone";
import { matchesAllTerms } from "@/lib/search";
import { PageHeader } from "@/components/page-header";
import { CollapsibleSection } from "@/components/ui/collapsible-section";
import { confirmAction } from "@/components/ui/confirm";
import { RegisterDialog, type RegisterOption } from "@/components/ui/register-options";

type Registrable = "pago" | "gasto" | "cuenta";
const REGISTER_OPTIONS: RegisterOption<Registrable>[] = [
  { id: "pago", icon: TrendingUp, label: "Pago recibido", description: "Dinero que entró a tu negocio." },
  { id: "gasto", icon: TrendingDown, label: "Gasto", description: "Dinero que salió de tu negocio." },
  { id: "cuenta", icon: CalendarClock, label: "Cuenta por cobrar", description: "Dinero que te deben y aún no pagan." },
];

interface Balance {
  ingresos: number;
  egresos: number;
  balance: number;
  currency: string;
  porMoneda: CurrencyTotals[];
  periodo: string;
}

interface CuentaPorCobrar {
  id: string;
  concept: string;
  contactName: string | null;
  totalAmount: number;
  paidAmount: number;
  currency: string;
  status: string;
}

interface Pago {
  id: string;
  monto: number;
  currency: string;
  metodo: string;
  referencia: string | null;
  contactName: string | null;
  projectName: string | null;
  fecha: string;
}

interface Gasto {
  id: string;
  descripcion: string;
  categoria: string;
  proveedor: string | null;
  expedienteTitle: string | null;
  projectName: string | null;
  monto: number;
  currency: string;
  metodo: string;
  fecha: string;
}

interface FinancialGoal {
  id: string;
  name: string;
  targetAmount: number;
  currentAmount: number;
  targetDate: string | null;
}

interface BalanceData {
  balance: Balance;
  cuentasPorCobrar: CuentaPorCobrar[];
  pagosRecientes: Pago[];
  gastosRecientes: Gasto[];
  timezone: string;
  canManageRecords?: boolean;
}

function formatCurrency(amount: number, currency = "MXN"): string {
  return `${amount < 0 ? "−" : ""}${formatMoneyCents(Math.abs(amount), currency)}`;
}

/** Lo que entró y salió en otra moneda. Va aparte: nunca se suma con el neto del negocio. */
function OtherCurrencies({ totals }: { totals: CurrencyTotals[] | undefined }) {
  const others = (totals ?? []).slice(1);
  if (others.length === 0) return null;
  return (
    <div data-otras-monedas className="mt-3 space-y-2 border-t pt-3">
      <p className="text-xs text-text-2">En otra moneda, sin convertir ni sumar</p>
      {others.map((row) => (
        <DataFields key={row.currency} columns={3} items={[
          { label: `Neto ${row.currency}`, value: formatCurrency(row.balance, row.currency) },
          { label: "Ingresos", value: formatCurrency(row.ingresos, row.currency), tone: "text-success-text" },
          { label: "Egresos", value: formatCurrency(row.egresos, row.currency), tone: "text-danger-text" },
        ]} />
      ))}
    </div>
  );
}

function formatDate(dateStr: string, timezone: string): string {
  return new Date(dateStr).toLocaleDateString("es-MX", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: timezone,
  });
}

export function BalanceClient({ tabs }: { tabs?: ReactNode } = {}) {
  const phone = useIsPhone();
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [register, setRegister] = useState<"menu" | Registrable | null>(null);
  const [from, setFrom] = useState(() => zonedMonthBounds().from);
  const [to, setTo] = useState(() => zonedMonthBounds().to);
  const [period, setPeriod] = useState("");
  const [data, setData] = useRemembered<BalanceData | null>("balance", null, period === "");
  const [error, setError] = useState("");
  const [payingId, setPayingId] = useState<string | null>(null);
  const [deletingRecordId, setDeletingRecordId] = useState<string | null>(null);
  const [goals, setGoals] = useRemembered<FinancialGoal[] | null>("metas", null);
  const [goalForm, setGoalForm] = useState({ name: "", targetAmount: "", targetDate: "" });
  const [savingGoal, setSavingGoal] = useState(false);
  const [editingGoalId, setEditingGoalId] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    const [res, goalsRes] = await Promise.all([
      fetch(`/api/finances/balance?${period}`).catch(() => null),
      fetch("/api/finances/goals").catch(() => null),
    ]);
    if (!res?.ok) { setError((await res?.json())?.error?.message ?? "No se pudo cargar el balance"); return; }
    setError("");
    const json = (await res.json()) as BalanceData;
    setData(json);
    if (goalsRes?.ok) {
      const goalsJson = await goalsRes.json() as { goals?: FinancialGoal[] };
      const nextGoals = goalsJson.goals ?? [];
      setGoals(nextGoals);
    } else {
      setGoals(null);
      setError("No se pudieron leer las metas financieras.");
    }
    if (!period) {
      const bounds = zonedMonthBounds(new Date(), json.timezone);
      setFrom(bounds.from);
      setTo(bounds.to);
    }
  }, [period, setData, setGoals]);

  async function createGoal() {
    setSavingGoal(true);
    setError("");
    const response = await fetch(editingGoalId ? `/api/finances/goals/${editingGoalId}` : "/api/finances/goals", {
      method: editingGoalId ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: goalForm.name,
        targetAmount: Math.round(Number(goalForm.targetAmount) * 100),
        targetDate: goalForm.targetDate ? `${goalForm.targetDate}-01` : null,
      }),
    }).catch(() => null);
    setSavingGoal(false);
    if (!response?.ok) {
      setError("No se pudo guardar la meta financiera.");
      return;
    }
    setGoalForm({ name: "", targetAmount: "", targetDate: "" });
    setEditingGoalId(null);
    void refetch();
  }

  useEffect(() => {
    void refetch();
  }, [refetch]);

  const fromMonth = from.slice(0, 7);
  const toMonth = to.slice(0, 7);
  const monthlyGoal = fromMonth === toMonth
    ? goals?.find((goal) => goal.targetDate?.slice(0, 7) === fromMonth) ?? null
    : null;
  const main = data?.balance.currency ?? "MXN";
  const netResult = data?.balance.balance ?? 0;
  const goalDifference = monthlyGoal ? netResult - monthlyGoal.targetAmount : null;
  const goalPercent = monthlyGoal && monthlyGoal.targetAmount > 0
    ? (netResult / monthlyGoal.targetAmount) * 100
    : null;

  async function markAsPaid(cuenta: CuentaPorCobrar) {
    const remaining = cuenta.totalAmount - cuenta.paidAmount;
    if (remaining <= 0) return;
    setPayingId(cuenta.id);
    try {
      const res = await fetch("/api/charges", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chargeId: cuenta.id,
          monto: remaining,
          metodo: "completo",
          notas: "Marcado como pagado desde Balance",
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        setError(err?.error?.message ?? "No se pudo marcar como pagado");
        return;
      }
      void refetch();
    } catch {
      setError("Error de conexión");
    } finally {
      setPayingId(null);
    }
  }

  async function deleteLedgerRecord(kind: "payment" | "expense", id: string, label: string) {
    if (!data?.canManageRecords || deletingRecordId) return;
    if (!(await confirmAction({ title: `¿Eliminar ${label}?`, description: "Esta acción actualizará los totales financieros.", confirmLabel: "Eliminar", tone: "danger" }))) return;
    setDeletingRecordId(id);
    setError("");
    const endpoint = kind === "payment" ? "/api/charges" : "/api/expenses";
    const response = await fetch(`${endpoint}?id=${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => null);
    const result = await response?.json().catch(() => null) as { error?: { message?: string } } | null;
    setDeletingRecordId(null);
    if (!response?.ok) {
      setError(result?.error?.message ?? `No se pudo eliminar ${label}.`);
      return;
    }
    await refetch();
  }

  const timezone = data?.timezone ?? "America/Tijuana";
  const accounts = (data?.cuentasPorCobrar ?? []).filter((item) => matchesAllTerms(query, { text: [item.concept, item.contactName] }));
  const payments = (data?.pagosRecientes ?? []).filter((item) => matchesAllTerms(query, { text: ["pago", item.contactName, item.metodo, item.referencia, item.projectName] }));
  const expenses = (data?.gastosRecientes ?? []).filter((item) => matchesAllTerms(query, { text: ["gasto", item.descripcion, item.categoria, item.proveedor, item.expedienteTitle, item.projectName, item.metodo] }));
  const none = (empty: string) => query.trim() ? `Nada coincide con «${query.trim()}».` : empty;
  /** Entradas y salidas juntas, de la más reciente a la más antigua. */
  const movements = [
    ...payments.map((item) => ({ id: item.id, kind: "payment" as const, title: item.contactName ?? "Pago", date: item.fecha, amount: item.monto, currency: item.currency, detail: [{ label: "Método", value: item.metodo }, { label: "Referencia", value: item.referencia }, { label: "Proyecto", value: item.projectName }] })),
    ...expenses.map((item) => ({ id: item.id, kind: "expense" as const, title: item.descripcion, date: item.fecha, amount: item.monto, currency: item.currency, detail: [{ label: "Método", value: item.metodo }, { label: "Categoría", value: item.categoria }, { label: "Proveedor", value: item.proveedor }, { label: "Expediente", value: item.expedienteTitle }, { label: "Proyecto", value: item.projectName }] })),
  ].sort((a, b) => b.date.localeCompare(a.date));

  const registerProps = {
    onClose: () => setRegister(null),
    onBack: () => setRegister("menu"),
    onSaved: () => { setRegister(null); void refetch(); },
  };

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        module="Comercial · Crédito y Balance"
        title="Balance general"
        phoneExtras
        actions={<AddButton onClick={() => setRegister("menu")}>Registrar</AddButton>}
      >
        <ModuleSearch className="mt-3" value={query} onChange={setQuery} placeholder="Buscar pago o gasto…" />
        {tabs}
      </PageHeader>

      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        <div data-phone-extra className="mb-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
          <label className="grid w-full gap-1 text-xs font-medium text-text-2 sm:w-auto">Desde<Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="grid w-full gap-1 text-xs font-medium text-text-2 sm:w-auto">Hasta<Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
          <Button variant="outline" disabled={!from || !to || from > to} onClick={() => setPeriod(new URLSearchParams({ from, to }).toString())}>Aplicar periodo</Button>
          <span className="text-xs text-muted-foreground">Zona: {data?.timezone ?? "America/Tijuana"}</span>
          <PdfActions url={`/api/finances/balance?format=pdf&${period}`} filename="Balance-ZORRO-TECH.pdf" />
        </div>
        {error && <p role="alert" className="text-destructive">{error}</p>}
        {/* Mientras no se sabe, no se dice $0.00. */}
        {!data && !error && <Loading className="mb-4" label="Cargando el balance…" />}
        {data && <>
        {phone && (
          <section aria-label="Neto del periodo" className="mb-6 rounded-[16px] border bg-card p-4 shadow-xs" data-net-card>
            <p className="text-sm text-text-2">{period ? "Neto del periodo" : "Neto de este mes"}</p>
            <p className="mt-0.5 text-[30px] font-bold leading-tight tabular-nums">{formatCurrency(netResult, main)}</p>
            <DataFields className="mt-2" items={[
              { label: "Ingresos", value: formatCurrency(data?.balance.ingresos ?? 0, main), tone: "text-success-text" },
              { label: "Egresos", value: formatCurrency(data?.balance.egresos ?? 0, main), tone: "text-danger-text" },
            ]} />
            <OtherCurrencies totals={data?.balance.porMoneda} />
            {monthlyGoal && (
              <div role="progressbar" aria-label="Cumplimiento de la meta mensual" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.max(0, Math.min(100, Math.round(goalPercent ?? 0)))} className="mt-3 h-2 overflow-hidden rounded-full bg-accent">
                <div className="h-full rounded-full bg-brand" style={{ width: `${Math.max(0, Math.min(100, goalPercent ?? 0))}%` }} />
              </div>
            )}
            <p className="mt-3 text-sm">
              {monthlyGoal ? <>Meta del mes: <strong className="tabular-nums">{formatCurrency(monthlyGoal.targetAmount, main)}</strong> ({Math.round(goalPercent ?? 0)}%) </> : "Sin meta para este mes. "}
              <button type="button" className="min-h-11 text-text-2 underline underline-offset-4" onClick={() => {
                if (monthlyGoal) {
                  setEditingGoalId(monthlyGoal.id);
                  setGoalForm({ name: monthlyGoal.name, targetAmount: (monthlyGoal.targetAmount / 100).toFixed(2), targetDate: monthlyGoal.targetDate?.slice(0, 7) ?? "" });
                }
                document.getElementById("financial-goals-management")?.scrollIntoView({ behavior: "smooth" });
              }}>{monthlyGoal ? "Cambiar" : "Poner una"}</button>
            </p>
          </section>
        )}
        {phone && (
          <section aria-label="Pagos y gastos">
            <h3 className="mb-2 text-base font-bold">Pagos y gastos</h3>
            {movements.length === 0 ? <p className="text-sm text-text-2">{none("No hay pagos ni gastos en este periodo.")}</p> : (
              <PhoneList data-movements="">
                {movements.map((item) => (
                  <PhoneRow
                    key={`${item.kind}-${item.id}`}
                    icon={item.kind === "payment" ? Plus : Minus}
                    iconTone={item.kind === "payment" ? "bg-success-text text-background" : "bg-danger-text text-background"}
                    valueTone={item.kind === "payment" ? "text-success-text" : "text-danger-text"}
                    title={item.title}
                    fields={[{ label: "Fecha", value: formatDate(item.date, timezone) }, ...item.detail.filter((field) => field.value)]}
                    value={`${item.kind === "payment" ? "+" : "−"} ${formatCurrency(item.amount, item.currency)}`}
                    expanded={data?.canManageRecords ? openId === item.id : undefined}
                    onOpen={data?.canManageRecords ? () => setOpenId(openId === item.id ? null : item.id) : undefined}
                  >
                    {openId === item.id && data?.canManageRecords && (
                      <div className="border-t px-3.5 py-2.5">
                        <Button variant="outline" className="h-11 border-danger-soft text-danger-text" disabled={deletingRecordId !== null} onClick={() => void deleteLedgerRecord(item.kind, item.id, item.kind === "payment" ? "este pago" : "este gasto")}><Trash2 className="h-4 w-4" />{item.kind === "payment" ? "Eliminar pago" : "Eliminar gasto"}</Button>
                      </div>
                    )}
                  </PhoneRow>
                ))}
              </PhoneList>
            )}
          </section>
        )}
        {!phone && <CollapsibleSection title="Resumen financiero" storageKey="lumark.balance.summary" className="mb-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Card>
              <CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground"><TrendingUp className="h-4 w-4" />Ingresos del periodo</CardTitle></CardHeader>
              <CardContent><p className="text-2xl font-bold text-success-text">{formatCurrency(data?.balance.ingresos ?? 0, main)}</p></CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground"><TrendingDown className="h-4 w-4" />Egresos del periodo</CardTitle></CardHeader>
              <CardContent><p className="text-2xl font-bold text-danger-text">{formatCurrency(data?.balance.egresos ?? 0, main)}</p></CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground"><DollarSign className="h-4 w-4" />Meta mensual</CardTitle></CardHeader>
              <CardContent>
                {monthlyGoal ? <div className="space-y-2">
                <p className="text-xs text-muted-foreground">Objetivo · {formatCurrency(monthlyGoal.targetAmount, main)}</p>
                <p className={`text-xl font-bold ${goalDifference !== null && goalDifference >= 0 ? "text-success-text" : "text-danger-text"}`}>{formatCurrency(netResult, main)} netos</p>
                <p className={`text-sm font-medium ${goalDifference !== null && goalDifference >= 0 ? "text-success-text" : "text-danger-text"}`}>
                  Diferencia {formatCurrency(goalDifference ?? 0, main)} ({Math.round(goalPercent ?? 0)}% cumplido)
                </p>
                <div role="progressbar" aria-label="Cumplimiento de la meta mensual" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.max(0, Math.min(100, Math.round(goalPercent ?? 0)))} className="h-2 overflow-hidden rounded-full bg-subtle">
                  <div className={`h-full ${goalDifference !== null && goalDifference >= 0 ? "bg-success" : "bg-danger"}`} style={{ width: `${Math.max(0, Math.min(100, goalPercent ?? 0))}%` }} />
                </div>
                <Button size="sm" variant="outline" onClick={() => {
                  setEditingGoalId(monthlyGoal.id);
                  setGoalForm({ name: monthlyGoal.name, targetAmount: (monthlyGoal.targetAmount / 100).toFixed(2), targetDate: monthlyGoal.targetDate?.slice(0, 7) ?? "" });
                  document.getElementById("financial-goals-management")?.scrollIntoView({ behavior: "smooth" });
                }}>Editar meta</Button>
                </div> : <div>
                <p className="text-sm font-semibold">Meta sin establecer</p>
                <p className="mt-1 text-xs text-muted-foreground">Selecciona un solo mes para consultar o configurar su objetivo.</p>
                <p className={`mt-2 text-sm font-medium ${(data?.balance.balance ?? 0) >= 0 ? "text-success-text" : "text-danger-text"}`}>Resultado neto: {formatCurrency(data?.balance.balance ?? 0, main)}</p>
                </div>}
              </CardContent>
            </Card>
          </div>
          <OtherCurrencies totals={data?.balance.porMoneda} />
        </CollapsibleSection>}

        <div className="mt-8">
          <h3 className="mb-3 text-sm font-semibold">Cuentas por cobrar</h3>
          {accounts.length === 0 ? (
            <p className="text-xs text-muted-foreground">{none("No hay cuentas pendientes.")}</p>
          ) : (
            <div className="space-y-2">
              {accounts.map((cuenta) => (
                <div
                  key={cuenta.id}
                  className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border bg-card px-4 py-3"
                >
                  <div className="min-w-0 flex-1 basis-full sm:basis-0">
                    <p className="break-words text-sm font-semibold">{cuenta.concept}</p>
                    {cuenta.contactName && <p className="break-words text-xs text-text-2">{cuenta.contactName}</p>}
                    <DataFields className="mt-2" columns={3} items={[
                      { label: "Total", value: formatCurrency(cuenta.totalAmount, cuenta.currency) },
                      { label: "Pagado", value: formatCurrency(cuenta.paidAmount, cuenta.currency) },
                      { label: "Pendiente", value: formatCurrency(cuenta.totalAmount - cuenta.paidAmount, cuenta.currency) },
                    ]} />
                  </div>
                  <Badge variant={cuenta.status === "pagado" ? "success" : "warning"}>
                    {cuenta.status === "pagado" ? "Pagado" : "Pendiente"}
                  </Badge>
                  {cuenta.status !== "pagado" && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={payingId === cuenta.id}
                      onClick={() => void markAsPaid(cuenta)}
                    >
                      <CheckCircle className="mr-1 h-3.5 w-3.5" />
                      {payingId === cuenta.id ? "Procesando…" : "Marcar pagado"}
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {!phone && <><div className="mt-8">
          <h3 className="mb-3 text-sm font-semibold">Pagos recientes</h3>
          {payments.length === 0 ? (
            <p className="text-xs text-muted-foreground">{none("No hay pagos registrados.")}</p>
          ) : (
            <div className="space-y-2">
              {payments.map((pago) => (
                <div
                  key={pago.id}
                  className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border bg-card px-4 py-3"
                >
                  <div className="min-w-[60%] flex-1 sm:min-w-0">
                    {pago.contactName && <span className="text-sm font-medium">{pago.contactName}</span>}
                    <p className="text-xs text-muted-foreground">
                      {formatDate(pago.fecha, data?.timezone ?? "America/Tijuana")}
                    </p>
                  </div>
                  <span className="text-sm font-semibold text-success-text">
                    {formatCurrency(pago.monto, pago.currency)}
                  </span>
                  <span className="text-xs text-muted-foreground">{pago.metodo}</span>
                  {pago.referencia && (
                    <span className="text-xs text-muted-foreground">{pago.referencia}</span>
                  )}
                  {pago.projectName && <span className="text-xs text-muted-foreground">Proyecto: {pago.projectName}</span>}
                  {data?.canManageRecords && <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    disabled={deletingRecordId !== null}
                    aria-label="Eliminar pago"
                    title="Eliminar pago"
                    className="ml-auto text-destructive hover:text-destructive"
                    onClick={() => void deleteLedgerRecord("payment", pago.id, "este pago")}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="mt-8">
          <h3 className="mb-3 text-sm font-semibold">Gastos recientes</h3>
          {expenses.length === 0 ? (
            <p className="text-xs text-muted-foreground">{none("No hay gastos registrados.")}</p>
          ) : (
            <div className="space-y-2">
              {expenses.map((gasto) => (
                <div
                  key={gasto.id}
                  className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border bg-card px-4 py-3"
                >
                  <div className="min-w-[60%] flex-1 sm:min-w-0">
                    <p className="break-words text-sm font-semibold">{gasto.descripcion}</p>
                    <DataFields className="mt-1.5" columns={4} items={[
                      { label: "Fecha", value: formatDate(gasto.fecha, data?.timezone ?? "America/Tijuana") },
                      { label: "Categoría", value: gasto.categoria },
                      gasto.proveedor && { label: "Proveedor", value: gasto.proveedor },
                      gasto.expedienteTitle && { label: "Expediente", value: gasto.expedienteTitle },
                      gasto.projectName && { label: "Proyecto", value: gasto.projectName },
                    ]} />
                  </div>
                  <span className="text-sm font-semibold text-danger-text">
                    {formatCurrency(gasto.monto, gasto.currency)}
                  </span>
                  <span className="text-xs text-muted-foreground">{gasto.metodo}</span>
                  {data?.canManageRecords && <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    disabled={deletingRecordId !== null}
                    aria-label="Eliminar gasto"
                    title="Eliminar gasto"
                    className="ml-auto text-destructive hover:text-destructive"
                    onClick={() => void deleteLedgerRecord("expense", gasto.id, "este gasto")}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>}
                </div>
              ))}
            </div>
          )}
        </div>

        </>}

        </>}

        <section id="financial-goals-management" className="mt-8 space-y-3" aria-labelledby="financial-goals-heading">
          <div>
            <h3 id="financial-goals-heading" className="text-sm font-semibold">Metas financieras mensuales</h3>
            <p className="text-xs text-muted-foreground">Las metas se guardan por mes y año. El avance se consulta en la tarjeta «Meta mensual».</p>
          </div>
          <Card>
            <CardContent className="grid gap-3 pt-4 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_auto]">
              <label className="grid gap-1 text-xs font-medium text-text-2">Nombre<Input aria-label="Nombre de la meta" placeholder="Ej. Meta mensual" value={goalForm.name} onChange={(event) => setGoalForm((value) => ({ ...value, name: event.target.value }))} /></label>
              <label className="grid gap-1 text-xs font-medium text-text-2">Monto objetivo<NumberInput aria-label="Monto objetivo" min={0.01} placeholder="0.00" value={goalForm.targetAmount} onValueChange={(targetAmount) => setGoalForm((value) => ({ ...value, targetAmount }))} /></label>
              <label className="grid gap-1 text-xs font-medium text-text-2">Mes<Input aria-label="Mes y año de la meta" type="month" value={goalForm.targetDate} onChange={(event) => setGoalForm((value) => ({ ...value, targetDate: event.target.value }))} /></label>
              <Button className="self-end" disabled={savingGoal || !goalForm.name.trim() || !goalForm.targetDate || Number(goalForm.targetAmount) <= 0} onClick={() => void createGoal()}>{savingGoal ? "Guardando…" : editingGoalId ? "Guardar meta" : "Crear meta"}</Button>
            </CardContent>
          </Card>
        </section>
      </div>

      {register === "menu" && <RegisterDialog options={REGISTER_OPTIONS} onPick={setRegister} onClose={() => setRegister(null)} />}
      {register === "pago" && <NewPaymentDialog timezone={data?.timezone} {...registerProps} />}
      {register === "gasto" && <NewExpenseDialog timezone={data?.timezone} {...registerProps} />}
      {register === "cuenta" && <NewReceivable {...registerProps} />}
    </div>
  );
}
