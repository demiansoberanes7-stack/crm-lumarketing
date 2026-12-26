"use client";

import { useRef, useState, type ComponentProps } from "react";
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  PieChart,
  Pie,
  Cell,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  RadialBarChart,
  RadialBar,
  PolarAngleAxis,
} from "recharts";
import { cn } from "@/lib/utils";
import { useTapAway } from "@/lib/use-tap-away";

/*
 * Los colores van directos en cada marca, sin degradados `url(#…)`: Recharts 2
 * descarta los componentes propios que se ponen como hijos de una gráfica, así
 * que un `<ChartDefs />` nunca llegaba al SVG y áreas, barras y leyenda salían
 * invisibles.
 */
export const SERIES_COUNT = 8;

export function seriesColor(index: number) {
  return `var(--series-${(index % SERIES_COUNT) + 1})`;
}

const TOOLTIP_STYLE = {
  backgroundColor: "var(--bg-panel)",
  border: "1px solid var(--border-strong)",
  borderRadius: "9px",
  color: "var(--text)",
  boxShadow: "var(--shadow-md)",
  fontSize: 12,
};
const TOOLTIP_PROPS = {
  contentStyle: TOOLTIP_STYLE,
  labelStyle: { color: "var(--text)", fontWeight: 600 },
  itemStyle: { color: "var(--text)", padding: 0 },
  wrapperStyle: { zIndex: 5 },
};

const GRID_PROPS = { stroke: "var(--chart-grid)", vertical: false };
const TICK = { fill: "var(--chart-text)", fontSize: 10 };

const compact = new Intl.NumberFormat("es-MX", { notation: "compact", maximumFractionDigits: 1 });
const full = new Intl.NumberFormat("es-MX", { maximumFractionDigits: 2 });
const axisNumber = (value: number) => (Math.abs(value) >= 10_000 ? compact.format(value) : full.format(value));

type Format = (value: number) => string;

interface ChartProps {
  data: Record<string, unknown>[];
  height?: number;
  format?: Format;
}

function tooltipFormatter(format?: Format) {
  return (value: unknown, name: unknown): [string, string] => [
    (format ?? ((n: number) => full.format(n)))(Number(value)),
    String(name),
  ];
}

const yAxisProps = { tick: TICK, tickLine: false, axisLine: false, width: 40, tickFormatter: axisNumber };
const xAxisProps = { tick: TICK, tickLine: false, axisLine: false, minTickGap: 20, tickMargin: 6 };
const MARGIN = { top: 12, right: 12, left: 0, bottom: 0 };

function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <ul className="mt-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
      {items.map((item) => (
        <li key={item.label} className="flex min-w-0 items-center gap-1.5 text-[11px] text-text-2">
          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: item.color }} />
          <span className="min-w-0 break-words">{item.label}</span>
        </li>
      ))}
    </ul>
  );
}

/** Columnas verticales; con `yKeys` agrupa varias series. */
export function BarChartCard({ data, xKey, yKey, yKeys, height = 250, format }: ChartProps & { xKey: string; yKey: string; yKeys?: string[] }) {
  const keys = yKeys ?? [yKey];
  return (
    <div>
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={data} margin={MARGIN}>
          <CartesianGrid {...GRID_PROPS} />
          <XAxis dataKey={xKey} {...xAxisProps} />
          <YAxis {...yAxisProps} />
          <Tooltip {...TOOLTIP_PROPS} formatter={tooltipFormatter(format)} cursor={{ fill: "var(--chart-track)" }} />
          {keys.map((key, index) => (
            <Bar key={key} dataKey={key} fill={seriesColor(index)} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
          ))}
        </BarChart>
      </ResponsiveContainer>
      {keys.length > 1 && <Legend items={keys.map((key, index) => ({ label: key, color: seriesColor(index) }))} />}
    </div>
  );
}

/**
 * Barras horizontales: el nombre completo va arriba de cada barra y el valor al
 * lado, así que en el teléfono no se corta ninguna categoría.
 */
export function HorizontalBarChart({ data, yKey, xKey, height, format = (n) => full.format(n), colorOf }: ChartProps & { xKey: string; yKey: string; colorOf?: (name: string) => string }) {
  const rows = data.map((row) => ({ name: String(row[yKey]), value: Number(row[xKey]) || 0 }));
  const max = Math.max(0, ...rows.map((row) => row.value));
  return (
    <ul className="flex flex-col justify-center gap-3" style={{ minHeight: height }}>
      {rows.map((row, index) => (
        <li key={`${row.name}-${index}`}>
          <div className="flex items-baseline justify-between gap-3 text-[12px]">
            <span className="min-w-0 break-words text-text-2">{row.name}</span>
            <span className="shrink-0 font-semibold tabular-nums">{format(row.value)}</span>
          </div>
          <div className="mt-1 h-2.5 overflow-hidden rounded-r bg-[var(--chart-track)]">
            <div
              className="h-full rounded-r"
              style={{ width: `${max > 0 ? Math.max(0, (row.value / max) * 100) : 0}%`, background: colorOf?.(row.name) ?? seriesColor(0) }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Varias medidas por persona o categoría, legibles también en el teléfono. */
export function GroupedBars({ data, nameKey, series }: { data: Record<string, unknown>[]; nameKey: string; series: MountainSeries[] }) {
  const max = Math.max(1, ...data.flatMap((row) => series.map((item) => Number(row[item.key]) || 0)));
  return (
    <div>
      <ul className="grid gap-x-8 gap-y-5 md:grid-cols-2">
        {data.map((row, rowIndex) => (
          <li key={rowIndex}>
            <p className="break-words text-[12.5px] font-semibold">{String(row[nameKey])}</p>
            <ul className="mt-1.5 space-y-1">
              {series.map((item, index) => {
                const value = Number(row[item.key]) || 0;
                return (
                  <li key={item.key} className="flex items-center gap-2" title={`${item.label ?? item.key}: ${full.format(value)}`}>
                    <span className="sr-only">{item.label ?? item.key}</span>
                    <span className="h-2.5 rounded-r" style={{ width: `${(value / max) * 85}%`, minWidth: 2, background: item.color ?? seriesColor(index) }} />
                    <span className="shrink-0 text-[11px] font-medium tabular-nums text-text-2">{full.format(value)}</span>
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
      </ul>
      <Legend items={series.map((item, index) => ({ label: item.label ?? item.key, color: item.color ?? seriesColor(index) }))} />
    </div>
  );
}

/** Líneas para comparar series en el tiempo. */
export function LineChartCard({ data, xKey, yKeys, height = 250, format }: ChartProps & { xKey: string; yKeys: string[] }) {
  return (
    <div>
      <ResponsiveContainer width="100%" height={height}>
        <LineChart data={data} margin={MARGIN}>
          <CartesianGrid {...GRID_PROPS} />
          <XAxis dataKey={xKey} {...xAxisProps} />
          <YAxis {...yAxisProps} />
          <Tooltip {...TOOLTIP_PROPS} formatter={tooltipFormatter(format)} />
          {yKeys.map((key, index) => (
            <Line key={key} type="monotone" dataKey={key} stroke={seriesColor(index)} strokeWidth={2} dot={false} activeDot={{ r: 4, stroke: "var(--bg-panel)", strokeWidth: 2 }} isAnimationActive={false} />
          ))}
        </LineChart>
      </ResponsiveContainer>
      {yKeys.length > 1 && <Legend items={yKeys.map((key, index) => ({ label: key, color: seriesColor(index) }))} />}
    </div>
  );
}

/** Pastel o dona con leyenda de cantidad y porcentaje. */
export function PieChartCard({ data, nameKey, valueKey, height = 250, inner = false, format = (n) => full.format(n) }: ChartProps & { nameKey: string; valueKey: string; inner?: boolean }) {
  const total = data.reduce((sum, entry) => sum + (Number(entry[valueKey]) || 0), 0);
  return (
    <div>
      <ResponsiveContainer width="100%" height={Math.max(120, height - 50)}>
        <PieChart>
          <Pie data={data} cx="50%" cy="50%" innerRadius={inner ? "62%" : 0} outerRadius="94%" dataKey={valueKey} nameKey={nameKey} stroke="var(--bg-panel)" strokeWidth={2} isAnimationActive={false}>
            {data.map((_, index) => <Cell key={index} fill={seriesColor(index)} />)}
          </Pie>
          <Tooltip {...TOOLTIP_PROPS} formatter={tooltipFormatter(format)} />
        </PieChart>
      </ResponsiveContainer>
      <ul className="mt-3 space-y-1">
        {data.map((entry, index) => {
          const value = Number(entry[valueKey]) || 0;
          return (
            <li key={index} className="flex items-center gap-2 text-[12px]">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: seriesColor(index) }} />
              <span className="min-w-0 flex-1 break-words text-text-2">{String(entry[nameKey])}</span>
              <span className="shrink-0 font-semibold tabular-nums">{format(value)}</span>
              <span className="w-9 shrink-0 text-right tabular-nums text-text-3">{total > 0 ? `${((value / total) * 100).toFixed(0)}%` : "—"}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export type MountainSeries = { key: string; label?: string; color?: string };

/**
 * Montañas: áreas curvas translúcidas, una por serie, que nacen de la misma
 * base. La más alta se dibuja al fondo para que ninguna tape a las demás, y al
 * tocar un nombre de la leyenda se aísla esa montaña.
 */
export function MountainChart({ data, xKey, series, height = 264, format }: ChartProps & { xKey: string; series: MountainSeries[] }) {
  const [focus, setFocus] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  // La gráfica y sus nombres se siguen usando; tocar fuera de ellos muestra todas otra vez.
  useTapAway(focus !== null, () => setFocus(null), (target) => !(target instanceof Element && root.current?.contains(target) && target.closest("button, .recharts-wrapper")));
  const styled = series.map((item, index) => ({ key: item.key, label: item.label ?? item.key, color: item.color ?? seriesColor(index) }));
  const peak = (key: string) => Math.max(0, ...data.map((row) => Number(row[key]) || 0));
  const visible = focus && styled.some((item) => item.key === focus) ? styled.filter((item) => item.key === focus) : styled;
  const drawn = [...visible].sort((a, b) => peak(b.key) - peak(a.key));
  const last = data[data.length - 1];
  return (
    <div ref={root}>
      <div role="img" aria-label={styled.map((item) => `${item.label}: ${full.format(Number(last?.[item.key]) || 0)}`).join(", ")}>
        <ResponsiveContainer width="100%" height={height}>
          <AreaChart data={data} margin={MARGIN}>
            <CartesianGrid {...GRID_PROPS} />
            <XAxis dataKey={xKey} {...xAxisProps} />
            <YAxis {...yAxisProps} allowDecimals={false} />
            <Tooltip {...TOOLTIP_PROPS} formatter={tooltipFormatter(format)} itemSorter={(item) => -Number(item.value)} />
            {drawn.map((item) => (
              <Area
                key={item.key}
                type="monotone"
                dataKey={item.key}
                name={item.label}
                stroke={item.color}
                strokeWidth={2}
                fill={item.color}
                fillOpacity={0.6}
                dot={data.length === 1 ? { r: 4, fill: item.color, fillOpacity: 1 } : false}
                activeDot={{ r: 4, fill: item.color, fillOpacity: 1, stroke: "var(--bg-panel)", strokeWidth: 2 }}
                isAnimationActive={false}
              />
            ))}
          </AreaChart>
        </ResponsiveContainer>
      </div>
      {styled.length > 1 && (
        <div className="mt-2 flex flex-wrap justify-center gap-1.5">
          {styled.map((item) => (
            <button
              key={item.key}
              type="button"
              aria-pressed={focus === item.key}
              onClick={() => setFocus(focus === item.key ? null : item.key)}
              className={cn(
                "inline-flex min-h-8 max-w-full items-center gap-1.5 rounded-full border px-2.5 text-left text-[11px] transition-colors",
                focus === item.key ? "border-foreground text-foreground" : "border-border text-text-2 hover:text-foreground",
                focus && focus !== item.key && "opacity-50"
              )}
            >
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: item.color }} />
              <span className="min-w-0 break-words">{item.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Áreas en el tiempo: misma montaña con la firma que usan las demás pantallas. */
export function AreaChartCard({ data, xKey, yKeys, labels, height = 250, format }: ChartProps & { xKey: string; yKeys: string[]; labels?: Record<string, string> }) {
  return <MountainChart data={data} xKey={xKey} series={yKeys.map((key) => ({ key, label: labels?.[key] }))} height={height} format={format} />;
}

/** Columnas: nombre explícito para el tipo "Gráfica de Columnas". */
export function ColumnChartCard(props: ComponentProps<typeof BarChartCard>) {
  return <BarChartCard {...props} />;
}

/** Donut: pastel con centro, con el mismo color compartido por sector. */
export function DonutChartCard(props: ComponentProps<typeof PieChartCard>) {
  return <PieChartCard {...props} inner />;
}

/** Medidor semicircular, acotado al rango configurado. */
export function GaugeChart({ value, max = 100, label, height = 200, color = seriesColor(0) }: { value: number; max?: number; label?: string; height?: number; color?: string }) {
  const pct = max > 0 ? Math.max(0, Math.min((value / max) * 100, 100)) : 0;
  return (
    <div className="relative" role="img" aria-label={`${label ?? "Avance"}: ${pct.toFixed(0)}%`}>
      <ResponsiveContainer width="100%" height={height}>
        <RadialBarChart cx="50%" cy="92%" innerRadius="120%" outerRadius="160%" startAngle={180} endAngle={0} data={[{ value: pct }]}>
          <PolarAngleAxis type="number" domain={[0, 100]} tick={false} />
          <RadialBar background={{ fill: "var(--chart-track)" }} dataKey="value" fill={color} cornerRadius={8} isAnimationActive={false} />
        </RadialBarChart>
      </ResponsiveContainer>
      <p className="absolute inset-x-0 bottom-[6%] text-center text-[24px] font-semibold leading-none">{pct.toFixed(0)}%</p>
    </div>
  );
}

/** Barras apiladas. */
export function StackedBarChart({ data, xKey, yKeys, height = 250, format }: ChartProps & { xKey: string; yKeys: string[] }) {
  return (
    <div>
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={data} margin={MARGIN}>
          <CartesianGrid {...GRID_PROPS} />
          <XAxis dataKey={xKey} {...xAxisProps} />
          <YAxis {...yAxisProps} />
          <Tooltip {...TOOLTIP_PROPS} formatter={tooltipFormatter(format)} cursor={{ fill: "var(--chart-track)" }} />
          {yKeys.map((key, index) => (
            <Bar key={key} dataKey={key} stackId="a" fill={seriesColor(index)} stroke="var(--bg-panel)" strokeWidth={1} maxBarSize={32} isAnimationActive={false} />
          ))}
        </BarChart>
      </ResponsiveContainer>
      <Legend items={yKeys.map((key, index) => ({ label: key, color: seriesColor(index) }))} />
    </div>
  );
}

/** Funnel chart (horizontal bars) with per-stage conversion %. */
export function FunnelChart({ data, height = 200, formatValue = (value) => String(value) }: { data: { stage: string; value: number }[]; height?: number; formatValue?: (value: number) => string }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <div className="space-y-2" style={{ minHeight: height }}>
      {data.map((d, index) => {
        const prev = index > 0 ? data[index - 1]!.value : null;
        const conv = prev != null && prev > 0 ? (d.value / prev) * 100 : null;
        return (
          <div key={d.stage} className="flex min-w-0 items-center gap-2 sm:gap-3">
            <span title={d.stage} className="w-20 shrink-0 truncate text-right text-xs text-muted-foreground sm:w-24">{d.stage}</span>
            <div className="h-7 min-w-0 flex-1 overflow-hidden rounded-md bg-[var(--chart-track)]">
              <div
                className="h-full rounded-md transition-all"
                style={{
                  width: `${(d.value / max) * 100}%`,
                  background: seriesColor(index),
                }}
              />
            </div>
            <span className="w-24 shrink-0 text-right text-xs font-medium tabular-nums text-muted-foreground">{formatValue(d.value)}</span>
            <span className="w-10 shrink-0 text-right text-[10px] font-semibold tabular-nums text-foreground">
              {conv != null ? `${conv.toFixed(0)}%` : "—"}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** Fila del Gantt: una barra horizontal con rango de fechas y barra de progreso. */
export interface GanttItem {
  id: string;
  name: string;
  startDate: string;
  endDate: string | null;
  progress?: number;
  status?: string;
  priority?: string | null;
}

const STATUS_COLORS: Record<string, string> = {
  activo: "var(--chart-1)",
  en_proceso: "var(--chart-2)",
  completado: "var(--chart-3)",
  cerrado: "var(--chart-3)",
  terminado: "var(--chart-3)",
  pendiente: "var(--chart-4)",
  no_empezado: "var(--chart-5)",
  borrador: "var(--chart-5)",
  en_revision: "var(--chart-2)",
  cancelado: "var(--chart-track)",
};

function statusColor(status?: string) {
  return STATUS_COLORS[status ?? ""] ?? "var(--chart-1)";
}

/**
 * Diagrama de Gantt en SVG puro: eje X con fechas, barras por fila, y una
 * barra de progreso interior cuando el ítem tiene `progress` (0-100).
 */
export function GanttChart({ items, height = 280 }: { items: GanttItem[]; height?: number }) {
  if (items.length === 0) {
    return <p className="py-8 text-center text-sm text-muted-foreground">Sin datos para el cronograma.</p>;
  }

  // Calcular rango de fechas: si todos tienen endDate, usar min/max; si no,
  // usar startDate min → hoy + 14 días de holgura.
  const today = new Date();
  const startDates = items.map((i) => new Date(i.startDate).getTime());
  const endDates = items
    .map((i) => (i.endDate ? new Date(i.endDate).getTime() : today.getTime() + 14 * 86_400_000));
  const minTime = Math.min(...startDates);
  const maxTime = Math.max(...endDates, today.getTime());
  const range = Math.max(1, maxTime - minTime);

  // Etiquetas del eje: 5 marcas equidistantes
  const ticks = Array.from({ length: 6 }, (_, i) => new Date(minTime + (range * i) / 5));
  const tickLabel = (d: Date) => d.toLocaleDateString("es-MX", { day: "numeric", month: "short" });

  const rowH = 28;
  const padLeft = 120;
  const padRight = 16;

  return (
    <div className="overflow-x-auto" style={{ maxHeight: height }}>
      <div className="min-w-[500px]">
        {/* Eje X */}
        <div className="relative mb-1 h-5" style={{ paddingLeft: padLeft, paddingRight: padRight }}>
          {ticks.map((d, i) => (
            <span
              key={i}
              className="absolute text-[10px] text-muted-foreground"
              style={{ left: `calc(${padLeft}px + (100% - ${padLeft + padRight}px) * ${i / 5})` }}
            >
              {tickLabel(d)}
            </span>
          ))}
        </div>
        {/* Filas */}
        <div className="space-y-1">
          {items.map((item, idx) => {
            const s = new Date(item.startDate).getTime();
            const e = item.endDate ? new Date(item.endDate).getTime() : today.getTime() + 7 * 86_400_000;
            const leftPct = ((s - minTime) / range) * 100;
            const widthPct = Math.max(2, ((e - s) / range) * 100);
            const color = statusColor(item.status);
            return (
              <div key={item.id} className="flex items-center gap-2" style={{ height: rowH }}>
                <span className="w-28 shrink-0 truncate text-xs text-muted-foreground" title={item.name}>
                  {item.name}
                </span>
                <div className="relative h-5 min-w-0 flex-1 rounded bg-[var(--chart-track)]">
                  <div
                    className="absolute inset-y-0.5 rounded"
                    style={{
                      left: `${leftPct}%`,
                      width: `${widthPct}%`,
                      background: `linear-gradient(90deg, ${color}, ${color})`,
                      opacity: 0.85,
                    }}
                  >
                    {/* Barra de progreso interior */}
                    {item.progress != null && item.progress > 0 && (
                      <div
                        className="absolute inset-y-0 left-0 rounded"
                        style={{ width: `${Math.min(100, item.progress)}%`, background: color, opacity: 0.4 }}
                      />
                    )}
                  </div>
                  {/* Línea de hoy */}
                  {idx === 0 && (
                    <div
                      className="absolute inset-y-0 w-px bg-muted-foreground/40"
                      style={{ left: `${((today.getTime() - minTime) / range) * 100}%` }}
                    />
                  )}
                </div>
                <span className="w-10 shrink-0 text-right text-[10px] tabular-nums text-muted-foreground">
                  {item.progress != null ? `${item.progress}%` : ""}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
