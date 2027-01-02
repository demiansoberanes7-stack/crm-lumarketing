"use client";

import { TabGlider } from "@/components/effects/parts";
import { useEffect, useState, type ReactNode } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/page-header";
import { formatMoneyCents } from "@/lib/money";
import type { CurrencyTotals } from "@/lib/money-totals";
import { cn } from "@/lib/utils";
import { BalanceClient } from "./balance-client";
import { RentasClient } from "./rentas-client";
import { DebtsClient } from "./debts-client";

type Tab = "rentas" | "balance" | "debts" | "resumen";

interface ResumenData {
  rentas: {
    contratos: number;
    rentaMensual: number;
    cobrado: number;
    porCobrar: number;
    porMoneda: Array<{ currency: string; rentaMensual: number; cobrado: number; porCobrar: number }>;
  };
  balance: { ingresos: number; egresos: number; balance: number; porMoneda: CurrencyTotals[] };
}

const TABS: Array<{ id: Tab; label: string }> = [
  { id: "balance", label: "Balance" },
  { id: "rentas", label: "Crédito" },
  { id: "debts", label: "Deudas" },
  { id: "resumen", label: "Resumen" },
];

/** Crédito y Deudas se confundían: cada pestaña dice quién le debe a quién. */
const DESCRIPTIONS: Record<Tab, string> = {
  balance: "Ingresos y egresos del negocio.",
  rentas: "Crédito es el dinero que tus clientes te deben a ti.",
  debts: "Deudas es el dinero que tu negocio le debe a otros.",
  resumen: "Créditos, cobranza y estado financiero del negocio en un solo lugar.",
};

function Resumen() {
  const [data, setData] = useState<ResumenData | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    void (async () => {
      try {
        const [rentasRes, balanceRes] = await Promise.all([
          fetch("/api/rentas/contratos"),
          fetch("/api/finances/balance"),
        ]);
        if (!rentasRes.ok || !balanceRes.ok) throw new Error("No se pudo cargar el resumen");
        const rentas = (await rentasRes.json()) as { resumen: ResumenData["rentas"] };
        const balance = (await balanceRes.json()) as { balance: ResumenData["balance"] };
        setData({ rentas: rentas.resumen, balance: balance.balance });
      } catch (err) {
        setError(err instanceof Error ? err.message : "Error desconocido");
      }
    })();
  }, []);

  /** Una cifra por moneda, en su propio renglón. La primera es la del negocio. */
  const each = <T extends { currency: string }>(list: T[], pick: (row: T) => number) =>
    list.filter((row, index) => index === 0 || pick(row) !== 0).map((row) => formatMoneyCents(pick(row), row.currency) ?? "");
  const rows: Array<[string, string[]]> = data
    ? [
        ["Créditos mensuales", [String(data.rentas.contratos)]],
        ["Cobro mensual", each(data.rentas.porMoneda, (row) => row.rentaMensual)],
        ["Crédito cobrado", each(data.rentas.porMoneda, (row) => row.cobrado)],
        ["Crédito por cobrar", each(data.rentas.porMoneda, (row) => row.porCobrar)],
        ["Ingresos del periodo", each(data.balance.porMoneda, (row) => row.ingresos)],
        ["Egresos del periodo", each(data.balance.porMoneda, (row) => row.egresos)],
        ["Balance", each(data.balance.porMoneda, (row) => row.balance)],
      ]
    : [];

  return (
    <div data-module="resumen">
      {error && (
        <p role="alert" className="rounded-md border border-danger-soft bg-danger-tint p-3 text-sm text-danger-text">
          {error}
        </p>
      )}
      <dl data-resumen-rentas-y-balance className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map(([label, values]) => (
          <Card key={label}>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle>
            </CardHeader>
            <CardContent>
              {values.map((value) => <p key={value} className="text-2xl font-bold tabular-nums">{value}</p>)}
            </CardContent>
          </Card>
        ))}
      </dl>
    </div>
  );
}

function ModuleTabs({
  tab,
  onSelect,
}: {
  tab: Tab;
  onSelect: (tab: Tab) => void;
}): ReactNode {
  return (
    <nav
      role="tablist"
      aria-label="Secciones de Crédito y Balance"
      data-rentas-tabs
      className="mt-3 flex gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
          <TabGlider />
      {TABS.map((item) => (
        <button
          key={item.id}
          type="button"
          role="tab"
          aria-selected={tab === item.id}
          data-rentas-tab={item.id}
          onClick={() => onSelect(item.id)}
          className={cn(
            "-mb-px shrink-0 border-b-2 px-3 py-2 text-[13px] font-medium transition-colors duration-150",
            tab === item.id
              ? "border-brand-text text-foreground"
              : "border-transparent text-text-2 hover:text-foreground"
          )}
        >
          {item.label}
        </button>
      ))}
    </nav>
  );
}

export function RentasYBalanceClient() {
  const [tab, setTab] = useState<Tab>("balance");
  const tabs = <ModuleTabs tab={tab} onSelect={setTab} />;

  if (tab === "balance") return <BalanceClient tabs={tabs} />;

  return (
    <div data-module="rentas-y-balance">
      <PageHeader
        module="Comercial · Crédito y Balance"
        title="Crédito y Balance"
        description={DESCRIPTIONS[tab]}
      >
        {tabs}
      </PageHeader>
      <div className="space-y-4 p-4 sm:space-y-6 sm:p-6">
        <section role="tabpanel" data-rentas-panel={tab}>
          {tab === "rentas" ? <RentasClient /> : tab === "debts" ? <DebtsClient /> : <Resumen />}
        </section>
      </div>
    </div>
  );
}
