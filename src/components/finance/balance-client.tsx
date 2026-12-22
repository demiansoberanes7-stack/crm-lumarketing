"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  DollarSign,
  TrendingDown,
  TrendingUp,
  Plus,
  CheckCircle,
  ReceiptText,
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

interface BalanceData {
  balance: Balance;
  cuentasPorCobrar: CuentaPorCobrar[];
  pagosRecientes: Pago[];
  gastosRecientes: Gasto[];
}

function formatCurrency(amount: number): string {
  return `$${(amount / 100).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString("es-MX", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function FinancialKpi({
  label,
  value,
  icon,
  tone,
  detail,
  loading,
}: {
  label: string;
  value: number;
  icon: ReactNode;
  tone: "success" | "danger" | "neutral";
  detail: string;
  loading: boolean;
}) {
  const toneClass = {
    success: "border-success-soft bg-success-tint text-success-text",
    danger: "border-danger-soft bg-danger-tint text-danger-text",
    neutral: "border-info-soft bg-info-tint text-info-text",
  }[tone];
  const valueClass = {
    success: "text-success-text",
    danger: "text-danger-text",
    neutral: "text-foreground",
  }[tone];

  return (
    <Card className="stat-card overflow-hidden">
      <CardHeader className="flex-row items-center justify-between gap-3 pb-3">
        <CardTitle className="text-xs font-semibold text-text-2">{label}</CardTitle>
        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${toneClass}`} aria-hidden="true">
          {icon}
        </span>
      </CardHeader>
      <CardContent className="pb-4">
        {loading ? (
          <div className="ui-skeleton h-8 w-2/3" aria-label="Cargando importe" />
        ) : (
          <p className={`text-2xl font-semibold tracking-tight tabular-nums ${valueClass}`}>{formatCurrency(value)}</p>
        )}
        <p className="mt-2 text-[11px] text-text-3">{detail}</p>
      </CardContent>
    </Card>
  );
}

function SectionHeading({ title, count, icon }: { title: string; count: number; icon: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3.5 sm:px-5">
      <div className="flex items-center gap-2">
        <span className="text-text-3" aria-hidden="true">{icon}</span>
        <h2 className="text-sm font-semibold text-foreground">{title}</h2>
        <span className="rounded-full border border-border bg-panel px-2 py-0.5 text-[10px] font-semibold tabular-nums text-text-2">{count}</span>
      </div>
    </div>
  );
}

export function BalanceClient() {
  const [data, setData] = useState<BalanceData | null>(null);
  const [showPaymentDialog, setShowPaymentDialog] = useState(false);
  const [showExpenseDialog, setShowExpenseDialog] = useState(false);
  const [showReceivable, setShowReceivable] = useState(false);
  const [from, setFrom] = useState(() => zonedMonthBounds().from);
  const [to, setTo] = useState(() => zonedMonthBounds().to);
  const [period, setPeriod] = useState("");
  const [error, setError] = useState("");
  const [payingId, setPayingId] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    const res = await fetch(`/api/finances/balance?${period}`).catch(() => null);
    if (!res?.ok) { setError((await res?.json())?.error?.message ?? "No se pudo cargar el balance"); return; }
    setError("");
    const json = (await res.json()) as BalanceData;
    setData(json);
  }, [period]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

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

  const balanceValue = data?.balance.balance ?? 0;
  const isLoading = !data && !error;

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        module="Finanzas · Balance"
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
      />

      <PageHeader
        module="Finanzas · Balance"
        title="Balance General"
        description="Ingresos, egresos y cuentas por cobrar del periodo seleccionado."
        actions={
          <>
            <Button size="sm" variant="outline" onClick={() => setShowReceivable(true)}>
              <ReceiptText className="h-4 w-4" strokeWidth={1.8} />
              Nueva cuenta por cobrar
            </Button>
            <Button size="sm" onClick={() => setShowPaymentDialog(true)}>
              <Plus className="h-4 w-4" strokeWidth={1.8} />
              Registrar pago
            </Button>
            <Button size="sm" variant="outline" onClick={() => setShowExpenseDialog(true)}>
              <Plus className="h-4 w-4" strokeWidth={1.8} />
              Registrar gasto
            </Button>
          </>
        }
      />

      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[1600px] space-y-6 p-4 sm:p-6">
          <section className="ui-panel flex flex-col gap-3 p-3 sm:flex-row sm:flex-wrap sm:items-end sm:p-4" aria-label="Filtros del balance">
            <label className="w-full space-y-1.5 text-xs font-semibold text-text-2 sm:w-44">
              Desde
              <Input type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
            </label>
            <label className="w-full space-y-1.5 text-xs font-semibold text-text-2 sm:w-44">
              Hasta
              <Input type="date" value={to} onChange={(event) => setTo(event.target.value)} />
            </label>
            <Button className="h-10" disabled={!from || !to || from > to} onClick={() => setPeriod(new URLSearchParams({ from, to }).toString())}>
              Aplicar periodo
            </Button>
            <div className="sm:ml-auto">
              <PdfActions url={`/api/finances/balance?format=pdf&${period}`} filename="Balance-ZORRO-TECH.pdf" />
            </div>
          </section>

          {error ? (
            <div role="alert" className="flex items-start gap-3 rounded-xl border border-danger-soft bg-danger-tint px-4 py-3 text-sm text-danger-text">
              <span className="mt-0.5 h-2 w-2 shrink-0 rounded-full bg-danger" aria-hidden="true" />
              {error}
            </div>
          ) : null}
          {showReceivable ? <NewReceivable onClose={() => setShowReceivable(false)} onSaved={() => { setShowReceivable(false); void refetch(); }} /> : null}

          <section aria-labelledby="balance-kpis-title">
            <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
              <div>
                <p className="kicker">Resultado financiero</p>
                <h2 id="balance-kpis-title" className="mt-1 text-base font-semibold tracking-tight text-foreground">Resumen del periodo</h2>
              </div>
              {data?.balance.periodo ? <p className="text-xs text-text-3">{data.balance.periodo}</p> : null}
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3" aria-busy={isLoading}>
              <FinancialKpi
                label="Ingresos del periodo"
                value={data?.balance.ingresos ?? 0}
                icon={<TrendingUp className="h-4 w-4" strokeWidth={1.8} />}
                tone="success"
                detail="Pagos y cobros recibidos"
                loading={isLoading}
              />
              <FinancialKpi
                label="Egresos del periodo"
                value={data?.balance.egresos ?? 0}
                icon={<TrendingDown className="h-4 w-4" strokeWidth={1.8} />}
                tone="danger"
                detail="Gastos y salidas registradas"
                loading={isLoading}
              />
              <FinancialKpi
                label="Balance neto"
                value={balanceValue}
                icon={<DollarSign className="h-4 w-4" strokeWidth={1.8} />}
                tone={balanceValue >= 0 ? "success" : "danger"}
                detail="Ingresos menos egresos"
                loading={isLoading}
              />
            </div>
          </section>

          <section className="ui-panel overflow-hidden" aria-labelledby="receivables-title">
            <div id="receivables-title">
              <SectionHeading title="Cuentas por cobrar" count={data?.cuentasPorCobrar.length ?? 0} icon={<ReceiptText className="h-4 w-4" />} />
            </div>
            {isLoading ? (
              <div className="space-y-3 p-4 sm:p-5">
                <div className="ui-skeleton h-4 w-1/3" />
                <div className="ui-skeleton h-4 w-2/3" />
                <div className="ui-skeleton h-4 w-1/2" />
              </div>
            ) : (data?.cuentasPorCobrar ?? []).length === 0 ? (
              <div className="ui-empty mx-4 my-4 border-0 sm:mx-5 sm:my-5">
                <ReceiptText className="mb-3 h-6 w-6 text-text-3" aria-hidden="true" />
                <p className="text-sm font-medium text-foreground">No hay cuentas por cobrar</p>
                <p className="mt-1 text-xs text-text-3">Los cargos pendientes aparecerán aquí.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] border-collapse text-left text-xs">
                  <thead className="bg-subtle text-[11px] uppercase tracking-wide text-text-3">
                    <tr>
                      <th scope="col" className="px-4 py-3 font-semibold sm:px-5">Concepto</th>
                      <th scope="col" className="px-4 py-3 text-right font-semibold">Total</th>
                      <th scope="col" className="px-4 py-3 text-right font-semibold">Pagado</th>
                      <th scope="col" className="px-4 py-3 text-right font-semibold">Pendiente</th>
                      <th scope="col" className="px-4 py-3 font-semibold">Estado</th>
                      <th scope="col" className="px-4 py-3 text-right font-semibold sm:px-5">Acción</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {(data?.cuentasPorCobrar ?? []).map((cuenta) => {
                      const pending = cuenta.totalAmount - cuenta.paidAmount;
                      return (
                        <tr key={cuenta.id} className="transition-colors hover:bg-hover">
                          <td className="max-w-[280px] px-4 py-3.5 font-medium text-foreground sm:px-5">{cuenta.concept}</td>
                          <td className="whitespace-nowrap px-4 py-3.5 text-right tabular-nums text-text-2">{formatCurrency(cuenta.totalAmount)}</td>
                          <td className="whitespace-nowrap px-4 py-3.5 text-right font-semibold tabular-nums text-success-text">+{formatCurrency(cuenta.paidAmount)}</td>
                          <td className={`whitespace-nowrap px-4 py-3.5 text-right font-semibold tabular-nums ${pending > 0 ? "text-danger-text" : "text-success-text"}`}>{pending > 0 ? `−${formatCurrency(pending)}` : formatCurrency(0)}</td>
                          <td className="px-4 py-3.5"><Badge variant={cuenta.status === "pagado" ? "success" : "warning"}>{cuenta.status === "pagado" ? "Pagado" : "Pendiente"}</Badge></td>
                          <td className="px-4 py-3.5 text-right sm:px-5">
                            {cuenta.status !== "pagado" ? (
                              <Button size="sm" variant="outline" disabled={payingId === cuenta.id} onClick={() => void markAsPaid(cuenta)}>
                                <CheckCircle className="h-3.5 w-3.5" />
                                {payingId === cuenta.id ? "Procesando…" : "Marcar pagado"}
                              </Button>
                            ) : (
                              <span className="text-text-3" aria-label="Sin acción pendiente">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            <section className="ui-panel overflow-hidden" aria-labelledby="recent-payments-title">
              <div id="recent-payments-title">
                <SectionHeading title="Pagos recientes" count={data?.pagosRecientes.length ?? 0} icon={<TrendingUp className="h-4 w-4 text-success-text" />} />
              </div>
              {isLoading ? (
                <div className="space-y-3 p-4 sm:p-5"><div className="ui-skeleton h-4 w-2/3" /><div className="ui-skeleton h-4 w-1/2" /><div className="ui-skeleton h-4 w-3/5" /></div>
              ) : (data?.pagosRecientes ?? []).length === 0 ? (
                <p className="px-5 py-8 text-center text-sm text-text-3">No hay pagos registrados.</p>
              ) : (
                <ul className="divide-y divide-border">
                  {(data?.pagosRecientes ?? []).map((pago) => (
                    <li key={pago.id} className="flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-hover sm:px-5">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-success-soft bg-success-tint text-success-text" aria-hidden="true"><TrendingUp className="h-4 w-4" /></span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold capitalize text-foreground">{pago.metodo}</p>
                        <p className="mt-0.5 truncate text-[11px] text-text-3">{formatDate(pago.fecha)}{pago.referencia ? ` · ${pago.referencia}` : ""}</p>
                      </div>
                      <span className="shrink-0 text-sm font-semibold tabular-nums text-success-text">+{formatCurrency(pago.monto)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="ui-panel overflow-hidden" aria-labelledby="recent-expenses-title">
              <div id="recent-expenses-title">
                <SectionHeading title="Gastos recientes" count={data?.gastosRecientes.length ?? 0} icon={<TrendingDown className="h-4 w-4 text-danger-text" />} />
              </div>
              {isLoading ? (
                <div className="space-y-3 p-4 sm:p-5"><div className="ui-skeleton h-4 w-2/3" /><div className="ui-skeleton h-4 w-1/2" /><div className="ui-skeleton h-4 w-3/5" /></div>
              ) : (data?.gastosRecientes ?? []).length === 0 ? (
                <p className="px-5 py-8 text-center text-sm text-text-3">No hay gastos registrados.</p>
              ) : (
                <ul className="divide-y divide-border">
                  {(data?.gastosRecientes ?? []).map((gasto) => (
                    <li key={gasto.id} className="flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-hover sm:px-5">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-danger-soft bg-danger-tint text-danger-text" aria-hidden="true"><TrendingDown className="h-4 w-4" /></span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold text-foreground">{gasto.descripcion}</p>
                        <p className="mt-0.5 truncate text-[11px] text-text-3">{formatDate(gasto.fecha)} · {gasto.categoria} · <span className="capitalize">{gasto.metodo}</span></p>
                      </div>
                      <span className="shrink-0 text-sm font-semibold tabular-nums text-danger-text">−{formatCurrency(gasto.monto)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      </div>

      {showPaymentDialog && (
        <NewPaymentDialog
          onClose={() => setShowPaymentDialog(false)}
          onSaved={() => {
            setShowPaymentDialog(false);
            void refetch();
          }}
        />
      )}

      {showExpenseDialog && (
        <NewExpenseDialog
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
