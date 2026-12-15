"use client";

import { Wallet } from "lucide-react";
import { KpiCard, formatPercent } from "../kpi-card";
import { PieChartCard, AreaChartCard, GaugeChart, HorizontalBarChart } from "../charts";
import { ChartCard } from "../chart-card";
import { useDashboardCurrency } from "../currency-context";

interface Props {
  data: {
    total: number; expenseVsIncome: number | null;
    byCategory: { name: string; amount: number }[];
    bySupplier: { name: string; amount: number }[];
    byMonth: { month: string; amount: number }[];
  };
}

export function ExpensesSection({ data }: Props) {
  const { currency, usdMxnRate } = useDashboardCurrency();
  const divisor = 100 * (currency === "USD" ? usdMxnRate ?? 1 : 1);
  return (
    <section>
      <h2 className="mb-3 text-sm font-semibold text-muted-foreground flex items-center gap-2">
        <Wallet className="h-4 w-4" /> Gastos
      </h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-2 mb-4">
        <KpiCard title="% sobre Ingresos" value={formatPercent(data.expenseVsIncome)} />
        <KpiCard title="Categorías" value={data.byCategory.length} />
      </div>
      <div className="grid min-w-0 gap-4 lg:grid-cols-3">
        <ChartCard title="Gasto vs ingresos">
          {data.expenseVsIncome === null ? <p>N/D: sin ingresos en el período</p> : <GaugeChart value={data.expenseVsIncome} label="% gasto" />}
        </ChartCard>
        <ChartCard title="Por categoría">
          <PieChartCard data={data.byCategory.map((d) => ({ ...d, amount: d.amount / divisor }))} nameKey="name" valueKey="amount" inner />
        </ChartCard>
        <ChartCard title="Gastos por mes">
          <AreaChartCard data={data.byMonth.map((d) => ({ ...d, [currency]: d.amount / divisor }))} xKey="month" yKeys={[currency]} height={200} />
        </ChartCard>
      </div>
      {data.bySupplier.length > 0 && (
        <ChartCard title="Top proveedores" className="mt-4">
          <HorizontalBarChart data={data.bySupplier.map((d) => ({ ...d, amount: d.amount / divisor }))} yKey="name" xKey="amount" height={150} />
        </ChartCard>
      )}
    </section>
  );
}
