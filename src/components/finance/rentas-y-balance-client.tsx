"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/page-header";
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
  };
  balance: { ingresos: number; egresos: number; balance: number };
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

function formatCurrency(amount: number): string {
  return `$${(amount / 100).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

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

  const rows: Array<[string, number]> = data
    ? [
        ["Créditos mensuales", data.rentas.contratos],
        ["Cobro mensual", data.rentas.rentaMensual],
        ["Crédito cobrado", data.rentas.cobrado],
        ["Crédito por cobrar", data.rentas.porCobrar],
        ["Ingresos del periodo", data.balance.ingresos],
        ["Egresos del periodo", data.balance.egresos],
        ["Balance", data.balance.balance],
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
        {rows.map(([label, value]) => (
          <Card key={label}>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-bold tabular-nums">
                {label === "Créditos mensuales" ? value : formatCurrency(value)}
              </p>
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
