"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw, Target } from "lucide-react";
import { KpiCard, formatCurrency, formatNumber, formatPercent } from "./kpi-card";
import { FunnelChart, HorizontalBarChart } from "./charts";

type MetricValue = {
  value: number | null;
  availability: "available" | "no_data" | "not_applicable" | "pending";
  formatted: string | null;
};

interface CommercialData {
  period: string;
  resumen: {
    revenue: MetricValue;
    newLeads: MetricValue;
    closedDeals: MetricValue;
    winRate: MetricValue;
    netIncome: MetricValue;
  };
  embudo: {
    stages: { stage: string; value: number }[];
    leadToQualified: MetricValue;
    qualifiedToQuote: MetricValue;
    leadToWon: MetricValue;
    leadToQuote: MetricValue;
    quoteToWon: MetricValue;
    lossByReason: { key: string; label: string; value: number }[];
  };
  operaciones: { responseTimeHours: MetricValue };
};

function display(metric: MetricValue | undefined, format: (value: number) => string) {
  if (!metric || metric.availability !== "available" || metric.value == null) return "N/D";
  return format(metric.value);
}

export function CommercialSection({ period }: { period: string }) {
  const [data, setData] = useState<CommercialData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/commercial?period=${encodeURIComponent(period)}`);
      if (!response.ok) throw new Error(`status ${response.status}`);
      setData((await response.json()) as CommercialData);
    } catch {
      setError("No se pudo cargar el embudo comercial.");
    } finally {
      setLoading(false);
    }
  }, [period]);

  useEffect(() => { void load(); }, [load]);

  if (loading && !data) {
    return <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground"><RefreshCw className="h-4 w-4 animate-spin" /> Cargando embudo…</div>;
  }

  if (error && !data) return <p role="alert" className="rounded-lg border p-4 text-sm text-destructive">{error}</p>;
  if (!data) return null;

  return (
    <section className="space-y-4" aria-label="Embudo comercial del CRM">
      <header className="flex items-center justify-between">
        <h3 className="flex items-center gap-2 text-sm font-semibold"><Target className="h-4 w-4" /> Embudo de ventas</h3>
        <button type="button" onClick={() => void load()} disabled={loading} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground disabled:opacity-50">
          <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} /> Actualizar
        </button>
      </header>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <KpiCard title="Ingresos cobrados" value={display(data.resumen.revenue, formatCurrency)} />
        <KpiCard title="Nuevos prospectos" value={display(data.resumen.newLeads, formatNumber)} />
        <KpiCard title="Operaciones ganadas" value={display(data.resumen.closedDeals, formatNumber)} />
        <KpiCard title="Tasa de cierre" value={display(data.resumen.winRate, formatPercent)} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="chart-card rounded-xl border p-4">
          <h4 className="mb-4 text-sm font-semibold">Embudo del periodo · {data.period}</h4>
          <FunnelChart data={data.embudo.stages} />
        </div>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <KpiCard title="Prospecto → calificado" value={display(data.embudo.leadToQualified, formatPercent)} />
            <KpiCard title="Calificado → cotizado" value={display(data.embudo.qualifiedToQuote, formatPercent)} />
            <KpiCard title="Prospecto → ganado" value={display(data.embudo.leadToWon, formatPercent)} />
            <KpiCard title="Cotizado → ganado" value={display(data.embudo.quoteToWon, formatPercent)} />
          </div>
          <div className="chart-card rounded-xl border p-4">
            <h4 className="mb-3 text-sm font-semibold">Motivos de pérdida</h4>
            {data.embudo.lossByReason.length ? (
              <HorizontalBarChart data={data.embudo.lossByReason.map(({ label, value }) => ({ name: label, count: value }))} yKey="name" xKey="count" height={200} />
            ) : <p className="text-sm text-muted-foreground">Sin pérdidas registradas en el periodo.</p>}
          </div>
        </div>
      </div>
    </section>
  );
}
