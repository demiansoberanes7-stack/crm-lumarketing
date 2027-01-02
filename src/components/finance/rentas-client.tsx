"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { LoadError } from "@/components/load-error";
import { ModuleSearch } from "@/components/module-search";
import { Skeleton } from "@/components/ui/skeleton";
import { buildCredits, shortDate, summarizeCredits, type ChargeLike, type ContractLike, type CreditCharge, type CreditItem } from "@/lib/cartera";
import { matchesAllTerms } from "@/lib/search";
import { CarteraSummaryCard, DueLine, EmptyState, PaidProgress, pesos, StateBadge } from "./cartera-ui";
import { CreditFormDialog } from "./credit-form-dialog";
import { sendJson } from "./form-dialog";
import { RegisterPaymentDialog } from "./register-payment-dialog";
import { confirmAction } from "@/components/ui/confirm";

type CreditData = { contracts: ContractLike[]; charges: ChargeLike[]; today: string };

const SEARCH_FROM = 6;

export function RentasClient() {
  const [data, setData] = useState<CreditData | null>(null);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const [paying, setPaying] = useState<{ item: CreditItem; charge: CreditCharge } | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    const res = await fetch("/api/rentas/contratos").catch(() => null);
    if (!res?.ok) { setFailed(true); return; }
    setData(await res.json() as CreditData);
    setFailed(false);
  }, []);
  useEffect(() => { void refetch(); }, [refetch]);
  useEffect(() => { const q = new URLSearchParams(window.location.search).get("q"); if (q) setSearch(q); }, []);

  const today = data?.today ?? "";
  const items = useMemo(() => data ? buildCredits(data.contracts, data.charges, today) : [], [data, today]);
  const visible = items.filter((item) => matchesAllTerms(search, { text: [item.client, item.detail, item.responsible, ...item.charges.map((charge) => charge.concept)] }));
  const open = visible.filter((item) => item.state !== "liquidado");
  const closed = visible.filter((item) => item.state === "liquidado");

  function saved(message: string) {
    setAdding(false);
    setPaying(null);
    setError("");
    setNotice(message);
    void refetch();
  }

  /** Sin cobros se elimina; con cobros se cancela, para no borrar ingresos de tu Balance. */
  async function remove(item: CreditItem) {
    const cancel = item.paid > 0;
    if (!(await confirmAction(cancel
      ? { title: `¿Cancelar el crédito de ${item.client}?`, description: `Ya no se le cobrará lo que falta. Los ${pesos(item.paid, item.currency)} que cobraste se quedan en tu Balance.`, confirmLabel: "Cancelar crédito", tone: "danger" }
      : { title: `¿Eliminar el crédito de ${item.client} y todos sus cobros?`, description: "Esta acción no se puede deshacer.", confirmLabel: "Eliminar crédito", tone: "danger", slide: true }))) return;
    setDeletingId(item.id);
    const failure = await sendJson(`/api/rentas/contratos/${item.id}`, cancel ? "PATCH" : "DELETE", cancel ? { status: "cancelado" } : undefined);
    setDeletingId(null);
    if (failure) setError(failure);
    else saved(cancel ? "Crédito cancelado. Lo cobrado sigue en tu Balance." : "Crédito eliminado.");
  }

  function collect(item: CreditItem, charge: CreditCharge) {
    setNotice("");
    setPaying({ item, charge });
  }

  function card(item: CreditItem) {
    const paidCount = item.charges.filter((charge) => charge.pending === 0).length;
    return (
      <Card key={item.id} data-credito-id={item.id} className="space-y-3 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="break-words font-semibold">{item.client}</p>
            <p className="break-words text-sm text-text-2">{item.detail}{item.responsible ? ` · Responsable: ${item.responsible}` : ""}</p>
          </div>
          <StateBadge state={item.state} />
        </div>
        {item.next && <DueLine label={item.state === "vencido" ? "Debió pagar" : "Toca cobrar"} amount={item.next.pending} currency={item.currency} date={item.next.date} state={item.state} today={today} />}
        {item.overdue.count > 1 && <p className="text-sm text-danger-text">Tiene {item.overdue.count} pagos vencidos: {pesos(item.overdue.amount, item.currency)}</p>}
        <PaidProgress paid={item.paid} total={item.total} currency={item.currency} note={item.kind === "credito" ? `${paidCount} de ${item.charges.length} pagos` : undefined} />
        {item.next && <Button className="h-10 w-full sm:w-auto" onClick={() => collect(item, item.next!)}>Registrar cobro</Button>}
        {item.kind === "credito" && (
          <details className="border-t pt-3">
            <summary className="cursor-pointer text-sm font-medium text-text-2">Ver todos los pagos</summary>
            <ul className="mt-2 divide-y">
              {item.charges.map((charge) => (
                <li key={charge.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <span className="min-w-0">
                    <span className="block tabular-nums">{pesos(charge.total, item.currency)}{charge.date ? ` · ${shortDate(charge.date)}` : ""}</span>
                    <span className="block truncate text-xs text-text-2">{charge.pending > 0 && charge.pending < charge.total ? `Faltan ${pesos(charge.pending, item.currency)}` : charge.concept}</span>
                  </span>
                  {charge.pending === 0 ? <StateBadge state="liquidado" /> : <Button size="sm" variant="outline" onClick={() => collect(item, charge)}>Cobrar</Button>}
                </li>
              ))}
            </ul>
            {!item.cancelled && <Button className="mt-2" size="sm" variant="ghost" disabled={deletingId === item.id} onClick={() => void remove(item)}>{deletingId === item.id ? "Guardando…" : item.paid > 0 ? "Cancelar crédito" : "Eliminar crédito"}</Button>}
          </details>
        )}
      </Card>
    );
  }

  if (!data) return failed ? <LoadError message="No se pudieron leer los créditos." onRetry={() => void refetch()} /> : <Skeleton className="h-44 w-full" />;

  return (
    <div data-module="rentas" className="space-y-4">
      <CarteraSummaryCard title="Te deben en total" explain="Lo que tus clientes tienen que pagarte." summary={summarizeCredits(items)} action="Agregar cobro" unit={["pago", "pagos"]} onAction={() => { setNotice(""); setAdding(true); }} />
      {notice && <p role="status" className="rounded-md border border-success-soft bg-success-tint p-3 text-sm text-success-text">{notice}</p>}
      {error && <p role="alert" className="rounded-md border border-danger-soft bg-danger-tint p-3 text-sm text-danger-text">{error}</p>}
      {(items.length >= SEARCH_FROM || search) && <ModuleSearch value={search} onChange={setSearch} placeholder="Buscar por cliente, propiedad o concepto…" resultCount={visible.length} />}
      {open.length > 0 ? <div className="grid items-start gap-3 lg:grid-cols-2">{open.map(card)}</div> : (
        <EmptyState>{search ? "Ningún cobro pendiente coincide con tu búsqueda." : "Nadie te debe por ahora."}</EmptyState>
      )}
      {closed.length > 0 && (
        <details data-creditos-pagados className="rounded-xl border">
          <summary className="cursor-pointer px-4 py-3 text-sm font-medium">Ya pagados ({closed.length})</summary>
          <div className="grid items-start gap-3 border-t p-3 lg:grid-cols-2">{closed.map(card)}</div>
        </details>
      )}

      {adding && <CreditFormDialog contracts={data.contracts} onClose={() => setAdding(false)} onSaved={() => saved("Cobro guardado.")} />}
      {paying && (
        <RegisterPaymentDialog
          target={{ title: `Cobro a ${paying.item.client}`, description: `${paying.charge.concept} · Faltan ${pesos(paying.charge.pending, paying.item.currency)}`, suggested: paying.charge.pending, max: paying.charge.pending, maxLabel: "Todo", currency: paying.item.currency }}
          submitLabel="Registrar cobro"
          onPay={(payment) => sendJson("/api/charges", "POST", { chargeId: paying.charge.id, monto: payment.amount, metodo: payment.method, requestId: payment.requestId, notas: "Cobro registrado desde Crédito" })}
          onClose={() => setPaying(null)}
          onSaved={() => saved("Cobro registrado. Ya aparece como ingreso en Balance.")}
        />
      )}
    </div>
  );
}
