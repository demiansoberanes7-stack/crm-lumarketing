"use client";

import {
  AreaChartCard,
  BarChartCard,
  ColumnChartCard,
  DonutChartCard,
  LineChartCard,
  PieChartCard,
} from "./charts";
import { ChartCard } from "./chart-card";
import { useDashboardCurrency } from "./currency-context";

type NamedValue = { name: string; count: number };
type MonthlyAmount = { month: string; amount: number };

export function ChartTypesSection({
  byChannel,
  byMonth,
  bySource,
  byStage,
  byPriority,
  incomeByMonth,
}: {
  byChannel: NamedValue[];
  byMonth: { month: string; sent: number; approved: number }[];
  bySource: NamedValue[];
  byStage: NamedValue[];
  byPriority: NamedValue[];
  incomeByMonth: MonthlyAmount[];
}) {
  const { currency, usdMxnRate } = useDashboardCurrency();
  const divisor = 100 * (currency === "USD" ? usdMxnRate ?? 1 : 1);
  const areaData = incomeByMonth.map((d) => ({ ...d, [currency]: d.amount / divisor }));

  return (
    <section data-dashboard-chart-types className="space-y-3">
      <div>
        <h2 className="text-[15px] font-semibold tracking-[-0.01em]">Tipos de gráfica</h2>
        <p className="mt-0.5 text-[12px] text-text-2">
          Los mismos colores para la misma información en barras, líneas, pastel, columnas, donut y área.
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
          {[
            ["Principal", "var(--chart-1)"],
            ["Positivo", "var(--chart-2)"],
            ["Atención", "var(--chart-3)"],
            ["Secundario", "var(--chart-4)"],
          ].map(([label, color]) => (
            <span key={label} className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full" style={{ background: color }} />
              {label}
            </span>
          ))}
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-2 xl:grid-cols-3">
        <ChartCard title="Gráfica de Barras · compara categorías">
          {byChannel.length ? (
            <BarChartCard data={byChannel} xKey="name" yKey="count" height={190} />
          ) : (
            <p className="py-12 text-center text-xs text-muted-foreground">Sin canales en el período.</p>
          )}
          <p className="mt-1 text-[11px] text-muted-foreground">Útil para comparar valores entre categorías.</p>
        </ChartCard>

        <ChartCard title="Gráfica de Líneas · mira la evolución">
          <LineChartCard data={byMonth} xKey="month" yKeys={["sent", "approved"]} height={190} />
          <p className="mt-1 text-[11px] text-muted-foreground">Útil para ver tendencias en el tiempo.</p>
        </ChartCard>

        <ChartCard title="Gráfica de Pastel · partes de un total">
          {bySource.length ? (
            <PieChartCard data={bySource} nameKey="name" valueKey="count" height={190} />
          ) : (
            <p className="py-12 text-center text-xs text-muted-foreground">Sin orígenes registrados.</p>
          )}
          <p className="mt-1 text-[11px] text-muted-foreground">Útil para ver porcentajes de un total.</p>
        </ChartCard>

        <ChartCard title="Gráfica de Columnas · compara valores">
          {byStage.length ? (
            <ColumnChartCard data={byStage} xKey="name" yKey="count" height={190} />
          ) : (
            <p className="py-12 text-center text-xs text-muted-foreground">Sin etapas registradas.</p>
          )}
          <p className="mt-1 text-[11px] text-muted-foreground">Útil para comparar magnitude entre grupos.</p>
        </ChartCard>

        <ChartCard title="Gráfica de Donut · resalta un porcentaje">
          {byPriority.length ? (
            <DonutChartCard data={byPriority} nameKey="name" valueKey="count" height={190} />
          ) : (
            <p className="py-12 text-center text-xs text-muted-foreground">Sin prioridades registradas.</p>
          )}
          <p className="mt-1 text-[11px] text-muted-foreground">Útil para mostrar un indicador central.</p>
        </ChartCard>

        <ChartCard title="Gráfica de Área · resalta volumen">
          <AreaChartCard data={areaData} xKey="month" yKeys={[currency]} labels={{ [currency]: `Ingresos (${currency})` }} height={190} />
          <p className="mt-1 text-[11px] text-muted-foreground">Útil para mostrar crecimiento o acumulado.</p>
        </ChartCard>
      </div>
    </section>
  );
}
