"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  DollarSign,
  TrendingDown,
  TrendingUp,
  Plus,
  CheckCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { zonedMonthBounds } from "@/lib/dates";
import { NewPaymentDialog } from "./new-payment-dialog";
import { NewExpenseDialog } from "./new-expense-dialog";
import { NewReceivable } from "./new-receivable";
import { PdfActions } from "@/components/pdf-actions";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/page-header";

interface Balance {
  ingresos: number;
  egresos: number;
  balance: number;
  periodo: string;
}

interface CuentaPorCobrar {
  id: string;
  concept: string;
  totalAmount: number;
  paidAmount: number;
  status: string;
}

interface Pago {
  id: string;
  monto: number;
  metodo: string;
  referencia: string | null;
  fecha: string;
}

interface Gasto {
  id: string;
  descripcion: string;
  categoria: string;
  monto: number;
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
}

function formatCurrency(amount: number): string {
  return `$${(amount / 100).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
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
  const [data, setData] = useState<BalanceData | null>(null);
  const [showPaymentDialog, setShowPaymentDialog] = useState(false);
  const [showExpenseDialog, setShowExpenseDialog] = useState(false);
  const [showReceivable, setShowReceivable] = useState(false);
  const [from, setFrom] = useState(() => zonedMonthBounds().from);
  const [to, setTo] = useState(() => zonedMonthBounds().to);
  const [period, setPeriod] = useState("");
  const [error, setError] = useState("");
  const [payingId, setPayingId] = useState<string | null>(null);
  const [goals, setGoals] = useState<FinancialGoal[] | null>(null);
  const [goalForm, setGoalForm] = useState({ name: "", targetAmount: "", targetDate: "" });
  const [goalProgress, setGoalProgress] = useState<Record<string, string>>({});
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
      setGoalProgress(Object.fromEntries(nextGoals.map((goal) => [goal.id, (goal.currentAmount / 100).toFixed(2)])));
    } else {
      setGoals(null);
      setError("No se pudieron leer las metas financieras.");
    }
    if (!period) {
      const bounds = zonedMonthBounds(new Date(), json.timezone);
      setFrom(bounds.from);
      setTo(bounds.to);
    }
  }, [period]);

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

  async function saveGoalProgress(goal: FinancialGoal) {
    const currentAmount = Math.round(Number(goalProgress[goal.id]) * 100);
    if (!Number.isFinite(currentAmount) || currentAmount < 0 || currentAmount > goal.targetAmount) {
      setError("El avance debe estar entre cero y el monto de la meta.");
      return;
    }
    const response = await fetch(`/api/finances/goals/${goal.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ currentAmount }),
    }).catch(() => null);
    if (!response?.ok) {
      setError("No se pudo actualizar el avance de la meta.");
      return;
    }
    void refetch();
  }

  async function deleteGoal(goal: FinancialGoal) {
    if (!confirm(`¿Eliminar la meta «${goal.name}»?`)) return;
    const response = await fetch(`/api/finances/goals/${goal.id}`, { method: "DELETE" }).catch(() => null);
    if (!response?.ok) {
      setError("No se pudo eliminar la meta financiera.");
      return;
    }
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

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        module="Finanzas · Crédito y Balance"
        title="Balance General"
        actions={
          <>
            <Button size="sm" variant="outline" onClick={() => setShowReceivable(true)}>Nueva cuenta por cobrar</Button>
            <Button size="sm" onClick={() => setShowPaymentDialog(true)}>
              <Plus className="mr-1.5 h-4 w-4" strokeWidth={1.8} />
              Registrar Pago
            </Button>
            <Button size="sm" onClick={() => setShowExpenseDialog(true)}>
              <Plus className="mr-1.5 h-4 w-4" strokeWidth={1.8} />
              Registrar Gasto
            </Button>
          </>
        }
      >
        {tabs}
      </PageHeader>

      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
          <label className="w-full sm:w-auto">Desde<Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="w-full sm:w-auto">Hasta<Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
          <Button disabled={!from || !to || from > to} onClick={() => setPeriod(new URLSearchParams({ from, to }).toString())}>Aplicar periodo</Button>
          <span className="text-xs text-muted-foreground">Zona: {data?.timezone ?? "America/Tijuana"}</span>
          <PdfActions url={`/api/finances/balance?format=pdf&${period}`} filename="Balance-ZORRO-TECH.pdf" />
        </div>
        {error && <p role="alert" className="text-destructive">{error}</p>}
        {showReceivable && <NewReceivable onClose={() => setShowReceivable(false)} onSaved={() => { setShowReceivable(false); void refetch(); }} />}
        <section id="financial-goals-management" className="mt-8 space-y-3" aria-labelledby="financial-goals-heading">
          <div>
            <h3 id="financial-goals-heading" className="text-sm font-semibold">Metas financieras mensuales</h3>
            <p className="text-xs text-muted-foreground">Las metas se guardan por mes y año; el avance de la tarjeta usa el resultado neto cobrado menos egresos registrados.</p>
          </div>
          <Card>
            <CardContent className="grid gap-3 pt-4 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_auto]">
              <Input aria-label="Nombre de la meta" placeholder="Ej. Meta mensual" value={goalForm.name} onChange={(event) => setGoalForm((value) => ({ ...value, name: event.target.value }))} />
              <Input aria-label="Monto objetivo" type="number" min="0.01" step="0.01" placeholder="Monto objetivo" value={goalForm.targetAmount} onChange={(event) => setGoalForm((value) => ({ ...value, targetAmount: event.target.value }))} />
              <Input aria-label="Mes y año de la meta" type="month" value={goalForm.targetDate} onChange={(event) => setGoalForm((value) => ({ ...value, targetDate: event.target.value }))} />
              <Button disabled={savingGoal || !goalForm.name.trim() || !goalForm.targetDate || Number(goalForm.targetAmount) <= 0} onClick={() => void createGoal()}>{savingGoal ? "Guardando…" : editingGoalId ? "Guardar meta" : "Crear meta"}</Button>
            </CardContent>
          </Card>
          {goals === null ? <p className="text-xs text-muted-foreground">Metas no disponibles.</p> : goals.length === 0 ? <p className="text-xs text-muted-foreground">Aún no hay metas financieras.</p> : (
            <div className="grid gap-3 md:grid-cols-2">
              {goals.map((goal) => {
                const percent = Math.min(100, Math.round(goal.currentAmount / goal.targetAmount * 100));
                return <Card key={goal.id}>
                  <CardContent className="space-y-3 pt-4">
                    <div className="flex items-start justify-between gap-3">
                      <div><p className="font-medium">{goal.name}</p><p className="text-xs text-muted-foreground">Meta: {formatCurrency(goal.targetAmount)}{goal.targetDate ? ` · ${goal.targetDate}` : ""}</p></div>
                      <div className="flex gap-1">
                        <Button size="sm" variant="ghost" onClick={() => {
                          setEditingGoalId(goal.id);
                          setGoalForm({ name: goal.name, targetAmount: (goal.targetAmount / 100).toFixed(2), targetDate: goal.targetDate?.slice(0, 7) ?? "" });
                          document.getElementById("financial-goals-management")?.scrollIntoView({ behavior: "smooth" });
                        }}>Editar</Button>
                        <Button size="sm" variant="ghost" onClick={() => void deleteGoal(goal)}>Eliminar</Button>
                      </div>
                    </div>
                    <div role="progressbar" aria-label={`Avance de ${goal.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="h-2 overflow-hidden rounded-full bg-subtle"><div className="h-full bg-primary transition-[width]" style={{ width: `${percent}%` }} /></div>
                    <div className="flex items-center gap-2">
                      <Input aria-label={`Avance de ${goal.name} en moneda`} type="number" min="0" step="0.01" value={goalProgress[goal.id] ?? "0.00"} onChange={(event) => setGoalProgress((value) => ({ ...value, [goal.id]: event.target.value }))} />
                      <span className="shrink-0 text-xs text-muted-foreground">/ {formatCurrency(goal.targetAmount)}</span>
                      <Button size="sm" variant="outline" onClick={() => void saveGoalProgress(goal)}>Guardar avance</Button>
                    </div>
                  </CardContent>
                </Card>;
              })}
            </div>
          )}
        </section>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                <TrendingUp className="h-4 w-4" />
                Ingresos del periodo
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-bold text-success-text">
                {formatCurrency(data?.balance.ingresos ?? 0)}
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                <TrendingDown className="h-4 w-4" />
                Egresos del periodo
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-bold text-danger-text">
                {formatCurrency(data?.balance.egresos ?? 0)}
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                <DollarSign className="h-4 w-4" />
                Meta mensual
              </CardTitle>
            </CardHeader>
            <CardContent>
              {monthlyGoal ? <div className="space-y-2">
                <p className="text-xs text-muted-foreground">Objetivo · {formatCurrency(monthlyGoal.targetAmount)}</p>
                <p className={`text-xl font-bold ${goalDifference !== null && goalDifference >= 0 ? "text-success-text" : "text-danger-text"}`}>{formatCurrency(netResult)} netos</p>
                <p className={`text-sm font-medium ${goalDifference !== null && goalDifference >= 0 ? "text-success-text" : "text-danger-text"}`}>
                  Diferencia {formatCurrency(goalDifference ?? 0)} · {Math.round(goalPercent ?? 0)}% cumplido
                </p>
                <div role="progressbar" aria-label="Cumplimiento de la meta mensual" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.max(0, Math.min(100, Math.round(goalPercent ?? 0)))} className="h-2 overflow-hidden rounded-full bg-subtle">
                  <div className={`h-full ${goalDifference !== null && goalDifference >= 0 ? "bg-success-tint" : "bg-danger-tint"}`} style={{ width: `${Math.max(0, Math.min(100, goalPercent ?? 0))}%` }} />
                </div>
                <Button size="sm" variant="outline" onClick={() => {
                  setEditingGoalId(monthlyGoal.id);
                  setGoalForm({ name: monthlyGoal.name, targetAmount: (monthlyGoal.targetAmount / 100).toFixed(2), targetDate: monthlyGoal.targetDate?.slice(0, 7) ?? "" });
                  document.getElementById("financial-goals-management")?.scrollIntoView({ behavior: "smooth" });
                }}>Editar meta</Button>
              </div> : <div>
                <p className="text-sm font-semibold">Meta sin establecer</p>
                <p className="mt-1 text-xs text-muted-foreground">Selecciona un solo mes para consultar o configurar su objetivo.</p>
                <p className={`mt-2 text-sm font-medium ${(data?.balance.balance ?? 0) >= 0 ? "text-success-text" : "text-danger-text"}`}>Resultado neto: {formatCurrency(data?.balance.balance ?? 0)}</p>
              </div>}
            </CardContent>
          </Card>
        </div>

        <div className="mt-8">
          <h3 className="mb-3 text-sm font-semibold">Cuentas por cobrar</h3>
          {(data?.cuentasPorCobrar ?? []).length === 0 ? (
            <p className="text-xs text-muted-foreground">No hay cuentas pendientes.</p>
          ) : (
            <div className="space-y-2">
              {data?.cuentasPorCobrar.map((cuenta) => (
                <div
                  key={cuenta.id}
                  className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border bg-card px-4 py-3"
                >
                  <div className="min-w-[60%] flex-1 sm:min-w-0">
                    <span className="text-sm font-medium">{cuenta.concept}</span>
                    <p className="text-xs text-muted-foreground">
                      Total: {formatCurrency(cuenta.totalAmount)} · Pagado: {formatCurrency(cuenta.paidAmount)} · Pendiente: {formatCurrency(cuenta.totalAmount - cuenta.paidAmount)}
                    </p>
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

        <div className="mt-8">
          <h3 className="mb-3 text-sm font-semibold">Pagos recientes</h3>
          {(data?.pagosRecientes ?? []).length === 0 ? (
            <p className="text-xs text-muted-foreground">No hay pagos registrados.</p>
          ) : (
            <div className="space-y-2">
              {data?.pagosRecientes.map((pago) => (
                <div
                  key={pago.id}
                  className="flex items-center gap-4 rounded-lg border bg-card px-4 py-3"
                >
                  <div className="min-w-[60%] flex-1 sm:min-w-0">
                    <p className="text-xs text-muted-foreground">
                      {formatDate(pago.fecha, data?.timezone ?? "America/Tijuana")}
                    </p>
                  </div>
                  <span className="text-sm font-semibold text-success-text">
                    {formatCurrency(pago.monto)}
                  </span>
                  <span className="text-xs text-muted-foreground">{pago.metodo}</span>
                  {pago.referencia && (
                    <span className="text-xs text-muted-foreground">{pago.referencia}</span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="mt-8">
          <h3 className="mb-3 text-sm font-semibold">Gastos recientes</h3>
          {(data?.gastosRecientes ?? []).length === 0 ? (
            <p className="text-xs text-muted-foreground">No hay gastos registrados.</p>
          ) : (
            <div className="space-y-2">
              {data?.gastosRecientes.map((gasto) => (
                <div
                  key={gasto.id}
                  className="flex items-center gap-4 rounded-lg border bg-card px-4 py-3"
                >
                  <div className="min-w-[60%] flex-1 sm:min-w-0">
                    <span className="text-sm font-medium">{gasto.descripcion}</span>
                    <p className="text-xs text-muted-foreground">
                      {formatDate(gasto.fecha, data?.timezone ?? "America/Tijuana")} · {gasto.categoria}
                    </p>
                  </div>
                  <span className="text-sm font-semibold text-danger-text">
                    {formatCurrency(gasto.monto)}
                  </span>
                  <span className="text-xs text-muted-foreground">{gasto.metodo}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {showPaymentDialog && (
        <NewPaymentDialog
          timezone={data?.timezone}
          onClose={() => setShowPaymentDialog(false)}
          onSaved={() => {
            setShowPaymentDialog(false);
            void refetch();
          }}
        />
      )}

      {showExpenseDialog && (
        <NewExpenseDialog
          timezone={data?.timezone}
          onClose={() => setShowExpenseDialog(false)}
          onSaved={() => {
            setShowExpenseDialog(false);
            void refetch();
          }}
        />
      )}
    </div>
  );
}
