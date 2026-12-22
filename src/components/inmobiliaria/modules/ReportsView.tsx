import React, { useState } from 'react';
import { Info } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { Advisor, Lead, Property, RentPayment } from '@/types/crm';
import { formatMXN } from '@/lib/crm/crmLogic';
import { ChartLegend, ChartSimpleTooltip } from '@/components/ui/chart';

export interface ReportsViewProps {
  properties: Property[];
  leads: Lead[];
  advisors: Advisor[];
  payments: RentPayment[];
}

type PeriodOption = '30d' | 'trimestre' | '6m' | 'anual';

const PERIOD_MULTIPLIERS: Record<PeriodOption, number> = {
  '30d': 0.35,
  trimestre: 1,
  '6m': 1.85,
  anual: 3.4,
};

export const ReportsView: React.FC<ReportsViewProps> = ({
  properties,
  leads,
  advisors,
  payments,
}) => {
  const [period, setPeriod] = useState<PeriodOption>('trimestre');
  const mult = PERIOD_MULTIPLIERS[period];

  const salesVsRentalsData = [
    { mes: 'Jul', ventas: Math.round(24.5 * mult * 10) / 10, rentas: Math.round(2.1 * mult * 10) / 10 },
    { mes: 'Ago', ventas: Math.round(21.0 * mult * 10) / 10, rentas: Math.round(2.4 * mult * 10) / 10 },
    { mes: 'Sep', ventas: Math.round(29.4 * mult * 10) / 10, rentas: Math.round(2.6 * mult * 10) / 10 },
    { mes: 'Oct', ventas: Math.round(34.8 * mult * 10) / 10, rentas: Math.round(2.8 * mult * 10) / 10 },
    { mes: 'Nov', ventas: Math.round(38.6 * mult * 10) / 10, rentas: Math.round(3.1 * mult * 10) / 10 },
  ];

  const funnelStages = [
    { etapa: 'Nuevos', cantidad: leads.length },
    { etapa: 'Contactados', cantidad: leads.filter((l) => l.stage !== 'Nuevo').length },
    {
      etapa: 'Visita',
      cantidad: leads.filter((l) =>
        ['Visita agendada', 'Visita realizada', 'Oferta', 'Cerrado ganado'].includes(l.stage),
      ).length,
    },
    {
      etapa: 'Oferta',
      cantidad: leads.filter((l) => ['Oferta', 'Cerrado ganado'].includes(l.stage)).length,
    },
    {
      etapa: 'Cerrado',
      cantidad: leads.filter((l) => l.stage === 'Cerrado ganado').length,
    },
  ];

  const advisorPerformance = advisors.map((a) => ({
    nombre: a.name.split(' ')[0],
    cierres: Math.max(1, Math.round(a.closedDealsQuarter * mult)),
    volumenM: Math.round((a.monthlyVolumeMXN / 1_000_000) * mult * 10) / 10,
  }));

  const topViewedProperties = [...properties]
    .sort((a, b) => b.viewsCount - a.viewsCount)
    .slice(0, 5);

  const paidPayments = payments.filter((p) => p.status === 'Pagado').reduce((s, p) => s + p.amountMXN, 0);
  const totalPayments = payments.reduce((s, p) => s + p.amountMXN, 0);
  const collectionRate = totalPayments > 0 ? Math.round((paidPayments / totalPayments) * 100) : 0;

  return (
    <div className="space-y-5">
      {/* Demo Disclaimer + Period Selector */}
      <div className="flex flex-col justify-between gap-3 rounded-xl border border-info-soft bg-info-tint p-4 sm:flex-row sm:items-center">
        <div className="flex items-start gap-2.5">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-info-text" aria-hidden="true" />
          <p className="text-xs text-text-2">
            <strong>Datos de demostración:</strong> Los indicadores y series históricas presentadas corresponden al dataset de prueba de Lumark Propiedades para evaluación visual del módulo analítico.
          </p>
        </div>

        <select
          aria-label="Seleccionar periodo de reporte"
          value={period}
          onChange={(e) => setPeriod(e.target.value as PeriodOption)}
          className="ui-control h-11 w-full shrink-0 text-xs font-semibold sm:w-auto"
        >
          <option value="30d">Últimos 30 días</option>
          <option value="trimestre">Trimestre actual</option>
          <option value="6m">Últimos 6 meses</option>
          <option value="anual">Año 2026</option>
        </select>
      </div>

      {/* Summary Indicators */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="ui-panel p-4">
          <span className="text-xs text-text-3">Tiempo promedio de cierre</span>
          <p className="mt-1.5 font-display text-2xl font-bold text-foreground tabular-nums">
            34 días
          </p>
          <span className="text-[11px] text-success-text">
            Demo: -4 días vs. trimestre previo
          </span>
        </div>

        <div className="ui-panel p-4">
          <span className="text-xs text-text-3">Conversión de prospectos</span>
          <p className="mt-1.5 font-display text-2xl font-bold text-foreground tabular-nums">
            {Math.round(
              (leads.filter((l) => l.stage === 'Cerrado ganado').length / Math.max(1, leads.length)) *
                100,
            )}
            %
          </p>
          <span className="text-[11px] text-text-3">De ingreso a cierre ganado</span>
        </div>

        <div className="ui-panel p-4">
          <span className="text-xs text-text-3">Inventario disponible</span>
          <p className="mt-1.5 font-display text-2xl font-bold text-foreground tabular-nums">
            {properties.filter((p) => p.status === 'Disponible').length} inmuebles
          </p>
          <span className="text-[11px] text-text-3">De {properties.length} en cartera</span>
        </div>

        <div className="ui-panel p-4">
          <span className="text-xs text-text-3">Efectividad de cobranza</span>
          <p className="mt-1.5 font-display text-2xl font-bold text-success-text tabular-nums">
            {collectionRate}%
          </p>
          <span className="text-[11px] text-text-3 tabular-nums">
            {formatMXN(paidPayments)} cobrados
          </span>
        </div>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="chart-card min-w-0 rounded-xl border p-4 sm:p-5 lg:col-span-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <h3 className="text-sm font-semibold text-foreground">
              Ventas vs. rentas por periodo (Millones MXN · Demo)
            </h3>
            <ChartLegend
              items={[
                { label: 'Ventas (M)', color: 'var(--chart-1)' },
                { label: 'Rentas (M)', color: 'var(--chart-2)' },
              ]}
              className="sm:justify-end"
            />
          </div>
          <div className="mt-4 h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={salesVsRentalsData} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
                <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="var(--chart-grid)" />
                <XAxis dataKey="mes" tick={{ fontSize: 11, fill: 'var(--chart-text)' }} axisLine={false} tickLine={false} tickMargin={8} />
                <YAxis tick={{ fontSize: 11, fill: 'var(--chart-text)' }} axisLine={false} tickLine={false} tickMargin={6} />
                <Tooltip cursor={{ fill: 'var(--chart-track)', opacity: 0.45 }} content={<ChartSimpleTooltip />} />
                <Bar dataKey="ventas" name="Ventas (M)" fill="var(--chart-1)" radius={[6, 6, 0, 0]} maxBarSize={28} />
                <Bar dataKey="rentas" name="Rentas (M)" fill="var(--chart-2)" radius={[6, 6, 0, 0]} maxBarSize={28} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="chart-card min-w-0 rounded-xl border p-4 sm:p-5 lg:col-span-6">
          <h3 className="text-sm font-semibold text-foreground">
            Conversión del embudo comercial
          </h3>
          <div className="mt-4 h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={funnelStages} margin={{ top: 8, right: 8, bottom: 0, left: -18 }}>
                <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="var(--chart-grid)" />
                <XAxis dataKey="etapa" tick={{ fontSize: 11, fill: 'var(--chart-text)' }} axisLine={false} tickLine={false} tickMargin={8} />
                <YAxis tick={{ fontSize: 11, fill: 'var(--chart-text)' }} axisLine={false} tickLine={false} tickMargin={6} />
                <Tooltip content={<ChartSimpleTooltip />} />
                <Line type="monotone" dataKey="cantidad" name="Prospectos" stroke="var(--chart-1)" strokeWidth={2.5} dot={{ r: 4, fill: 'var(--chart-1)' }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Advisor Performance & Top Viewed Properties */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="chart-card min-w-0 rounded-xl border p-4 sm:p-5 lg:col-span-6">
          <h3 className="text-sm font-semibold text-foreground">
            Rendimiento por asesor (Volumen M MXN · Demo)
          </h3>
          <div className="mt-4 h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={advisorPerformance} layout="vertical" margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
                <CartesianGrid horizontal={false} strokeDasharray="3 3" stroke="var(--chart-grid)" />
                <XAxis type="number" tick={{ fontSize: 11, fill: 'var(--chart-text)' }} axisLine={false} tickLine={false} tickMargin={8} />
                <YAxis dataKey="nombre" type="category" tick={{ fontSize: 11, fill: 'var(--chart-text)' }} axisLine={false} tickLine={false} width={75} />
                <Tooltip cursor={{ fill: 'var(--chart-track)', opacity: 0.45 }} content={<ChartSimpleTooltip />} />
                <Bar dataKey="volumenM" name="Volumen (M MXN)" fill="var(--chart-1)" radius={[0, 6, 6, 0]} maxBarSize={24} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="ui-panel min-w-0 p-4 sm:p-5 lg:col-span-6">
          <h3 className="text-sm font-semibold text-foreground">
            Propiedades más consultadas
          </h3>
          <div className="mt-3 divide-y divide-border">
            {topViewedProperties.map((p) => (
              <div key={p.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-foreground">
                    {p.title}
                  </p>
                  <p className="mt-0.5 text-[11px] text-text-3">
                    {p.city} · {formatMXN(p.priceMXN)}
                  </p>
                </div>
                <span className="shrink-0 rounded-lg bg-panel px-2.5 py-1 text-xs font-bold text-text-2 tabular-nums">
                  {p.viewsCount} vistas
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
