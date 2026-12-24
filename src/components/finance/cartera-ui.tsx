"use client";

import type { ReactNode } from "react";
import { Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatMoneyCents } from "@/lib/money";
import { relativeDay, shortDate, type CarteraSummary, type DueState, type MoneyByCurrency } from "@/lib/cartera";
import { cn } from "@/lib/utils";

export function pesos(cents: number, currency = "MXN"): string {
  return formatMoneyCents(cents, currency) ?? "";
}

function totals(amounts: MoneyByCurrency): string {
  return Object.entries(amounts).map(([currency, cents]) => pesos(cents, currency)).join(" + ") || pesos(0);
}

/** Una sola tarjeta con lo que importa: cuánto es, qué está vencido y qué sigue. */
export function CarteraSummaryCard({ title, explain, summary, action, onAction, unit }: {
  title: string;
  explain: string;
  summary: CarteraSummary;
  action: string;
  onAction: () => void;
  unit: [string, string];
}) {
  const count = (n: number) => `${n} ${n === 1 ? unit[0] : unit[1]}`;
  return (
    <Card data-cartera-resumen className="p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-text-2">{title}</p>
          <p className="mt-0.5 text-3xl font-bold tabular-nums">{totals(summary.pending)}</p>
          <p className="mt-1 text-sm text-text-2">{explain}</p>
        </div>
        <Button className="h-11 w-full sm:w-auto" onClick={onAction}><Plus className="h-4 w-4" aria-hidden />{action}</Button>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-3 border-t pt-3">
        <div data-cartera-vencido>
          <dt className={cn("text-xs font-medium", summary.overdue.count > 0 ? "text-danger-text" : "text-text-2")}>Vencido</dt>
          <dd className={cn("text-base font-semibold tabular-nums", summary.overdue.count > 0 && "text-danger-text")}>{totals(summary.overdue.amount)}</dd>
          <dd className="text-xs text-text-2">{count(summary.overdue.count)}</dd>
        </div>
        <div data-cartera-proximo>
          <dt className="text-xs font-medium text-text-2">Próximos 30 días</dt>
          <dd className="text-base font-semibold tabular-nums">{totals(summary.upcoming.amount)}</dd>
          <dd className="text-xs text-text-2">{count(summary.upcoming.count)}</dd>
        </div>
      </dl>
    </Card>
  );
}

export function StateBadge({ state }: { state: DueState }) {
  if (state === "vencido") return <Badge variant="destructive">Vencido</Badge>;
  if (state === "liquidado") return <Badge variant="success">Pagado</Badge>;
  if (state === "proximo") return <Badge variant="warning">Próximo</Badge>;
  return <Badge variant="secondary">{state === "sin_fecha" ? "Sin fecha" : "Al corriente"}</Badge>;
}

export function DueLine({ label, amount, currency, date, state, today }: {
  label: string; amount: number; currency: string; date: string | null; state: DueState; today: string;
}) {
  if (state === "liquidado") return null;
  return (
    <p className="text-sm">
      {label}: <strong className="tabular-nums">{pesos(amount, currency)}</strong>
      {date && <span className={state === "vencido" ? "text-danger-text" : "text-text-2"}> · {shortDate(date)} ({relativeDay(date, today)})</span>}
    </p>
  );
}

export function PaidProgress({ paid, total, currency, note }: { paid: number; total: number; currency: string; note?: string }) {
  const percent = total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 0;
  return (
    <div className="space-y-1">
      <div className="h-1.5 overflow-hidden rounded-full bg-secondary" role="progressbar" aria-label="Avance de pago" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-full rounded-full bg-primary" style={{ width: `${percent}%` }} />
      </div>
      <p className="text-xs text-text-2">Pagado {pesos(paid, currency)} de {pesos(total, currency)}{note ? ` · ${note}` : ""}</p>
    </div>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <p className="rounded-xl border border-dashed p-8 text-center text-sm text-text-2">{children}</p>;
}
