"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { LoadError } from "@/components/load-error";
import { ModuleSearch } from "@/components/module-search";
import { Skeleton } from "@/components/ui/skeleton";
import { debtDue, sortByUrgency, summarizeDebts } from "@/lib/cartera";
import { matchesAllTerms } from "@/lib/search";
import { CarteraSummaryCard, DueLine, EmptyState, PaidProgress, pesos, StateBadge } from "./cartera-ui";
import { DebtFormDialog, type Debt } from "./debt-form-dialog";
import { sendJson } from "./form-dialog";
import { RegisterPaymentDialog } from "./register-payment-dialog";
import { confirmAction } from "@/components/ui/confirm";

const SEARCH_FROM = 6;

export function DebtsClient() {
  const [data, setData] = useState<{ debts: Debt[]; today: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [form, setForm] = useState<{ debt: Debt | null } | null>(null);
  const [paying, setPaying] = useState<Debt | null>(null);

  const refetch = useCallback(async () => {
    const res = await fetch("/api/debts").catch(() => null);
    if (!res?.ok) { setFailed(true); return; }
    setData(await res.json() as { debts: Debt[]; today: string });
    setFailed(false);
  }, []);
  useEffect(() => { void refetch(); }, [refetch]);

  const today = data?.today ?? "";
  const rows = useMemo(() => sortByUrgency(
    (data?.debts ?? []).map((debt) => ({ debt, due: debtDue(debt, today) })),
    (row) => row.due
  ), [data, today]);
  const visible = rows.filter(({ debt }) => matchesAllTerms(search, { text: [debt.concept, debt.creditor, debt.notes] }));
  const open = visible.filter((row) => row.due.state !== "liquidado");
  const closed = visible.filter((row) => row.due.state === "liquidado");

  function saved(message: string) {
    setForm(null);
    setPaying(null);
    setError("");
    setNotice(message);
    void refetch();
  }

  async function remove(debt: Debt) {
    if (!(await confirmAction({ title: `¿Eliminar la deuda «${debt.concept}»?`, description: "Esta acción no se puede deshacer.", confirmLabel: "Eliminar deuda", tone: "danger" }))) return;
    const failure = await sendJson(`/api/debts/${debt.id}`, "DELETE");
    if (failure) setError(failure);
    else saved("Deuda eliminada.");
  }

  function card({ debt, due }: (typeof rows)[number]) {
    return (
      <Card key={debt.id} data-deuda-id={debt.id} className="space-y-3 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="break-words font-semibold">{debt.creditor}</p>
            <p className="break-words text-sm text-text-2">{debt.concept}</p>
          </div>
          {debt.status === "cancelada" ? <span className="text-xs text-text-2">Cancelada</span> : <StateBadge state={due.state} />}
        </div>
        <DueLine label={due.state === "vencido" ? "Debiste pagar" : "Toca pagar"} amount={due.amount} currency={debt.currency} date={due.date} state={due.state} today={today} />
        <PaidProgress paid={debt.originalAmount - debt.remainingAmount} total={debt.originalAmount} currency={debt.currency} note={debt.remainingAmount > 0 ? `Faltan ${pesos(debt.remainingAmount, debt.currency)}` : undefined} />
        {due.state !== "liquidado" && (
          <div className="flex flex-wrap gap-2">
            <Button className="h-10 flex-1 sm:flex-none" onClick={() => { setNotice(""); setPaying(debt); }}>Registrar pago</Button>
            <Button className="h-10" variant="outline" onClick={() => { setNotice(""); setForm({ debt }); }}>Editar</Button>
            {debt.paymentsMade === 0 && <Button className="h-10" variant="ghost" onClick={() => void remove(debt)}>Eliminar</Button>}
          </div>
        )}
      </Card>
    );
  }

  if (!data) return failed ? <LoadError message="No se pudieron leer las deudas." onRetry={() => void refetch()} /> : <Skeleton className="h-44 w-full" />;

  const payingDue = paying ? debtDue(paying, today) : null;
  return (
    <div data-module="deudas" className="space-y-4">
      <CarteraSummaryCard title="Debes en total" explain="Lo que tu negocio tiene que pagar." summary={summarizeDebts(data.debts, today)} action="Agregar deuda" unit={["deuda", "deudas"]} onAction={() => { setNotice(""); setForm({ debt: null }); }} />
      {notice && <p role="status" className="rounded-md border border-success-soft bg-success-tint p-3 text-sm text-success-text">{notice}</p>}
      {error && <p role="alert" className="rounded-md border border-danger-soft bg-danger-tint p-3 text-sm text-danger-text">{error}</p>}
      {data.debts.length >= SEARCH_FROM && <ModuleSearch value={search} onChange={setSearch} placeholder="Buscar por acreedor o concepto…" resultCount={visible.length} />}
      {open.length > 0 ? <div className="grid gap-3 lg:grid-cols-2">{open.map(card)}</div> : (
        <EmptyState>{search ? "Ninguna deuda pendiente coincide con tu búsqueda." : "No tienes deudas pendientes."}</EmptyState>
      )}
      {closed.length > 0 && (
        <details data-deudas-pagadas className="rounded-xl border">
          <summary className="cursor-pointer px-4 py-3 text-sm font-medium">Ya pagadas o canceladas ({closed.length})</summary>
          <div className="grid gap-3 border-t p-3 lg:grid-cols-2">{closed.map(card)}</div>
        </details>
      )}

      {form && <DebtFormDialog debt={form.debt} onClose={() => setForm(null)} onSaved={() => saved(form.debt ? "Cambios guardados." : "Deuda guardada.")} />}
      {paying && payingDue && (
        <RegisterPaymentDialog
          target={{ title: `Pago a ${paying.creditor}`, description: `${paying.concept} · Debes ${pesos(paying.remainingAmount, paying.currency)}`, suggested: Math.min(paying.paymentAmount, paying.remainingAmount), max: paying.remainingAmount, maxLabel: "Todo", currency: paying.currency }}
          submitLabel="Registrar pago"
          onPay={(payment) => sendJson(`/api/debts/${paying.id}/payments`, "POST", payment)}
          onClose={() => setPaying(null)}
          onSaved={() => saved("Pago registrado. También quedó como gasto en Balance.")}
        />
      )}
    </div>
  );
}
