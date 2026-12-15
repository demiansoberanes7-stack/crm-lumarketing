"use client";

import { TrendingUp } from "lucide-react";
import { BarChartCard, LineChartCard } from "../charts";
import { ChartCard } from "../chart-card";
import { useDashboardCurrency } from "../currency-context";

interface Props {
  data: {
    netIncome: number; margin: number | null;
    incomeVsExpenses: { month: string; income: number; expense: number }[];
    weeklyCashFlow: { week: string; income: number; expense: number; net: number }[];
  };
}

export function ProfitabilitySection({ data }: Props) {
  const { currency, usdMxnRate } = useDashboardCurrency();
  const divisor = 100 * (currency === "USD" ? usdMxnRate ?? 1 : 1);
  return (
    <section>
      <h2 className="mb-3 text-sm font-semibold text-muted-foreground flex items-center gap-2">
        <TrendingUp className="h-4 w-4" /> Resultado de caja · ingresos cobrados menos gastos pagados
      </h2>
      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        <ChartCard title={`Ingresos vs gastos mensual (${currency})`}>
          <BarChartCard
            data={data.incomeVsExpenses.map((d) => ({ name: d.month.slice(5), Ingresos: d.income / divisor, Gastos: d.expense / divisor }))}
            xKey="name" yKey="Ingresos" yKeys={["Ingresos", "Gastos"]} height={200}
          />
        </ChartCard>
        <ChartCard title={`Flujo de caja semanal (${currency})`}>
          <LineChartCard
            data={data.weeklyCashFlow.map((d) => ({ name: d.week.slice(5), Neto: d.net / divisor }))}
            xKey="name" yKeys={["Neto"]} height={200}
          />
        </ChartCard>
      </div>
    </section>
  );
}
