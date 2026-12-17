"use client";

import { useCallback, useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import type { MetricCard, RealEstateAnalytics } from "@/server/real-estate-analytics/types";

function valueLabel(card: MetricCard): string {
  if (!card.available || card.value == null) return "sin dato";
  if (card.unit === "percent") return `${Math.round(card.value * 10) / 10}%`;
  if (card.unit === "currency") return `$${Math.round(card.value / 100).toLocaleString("es-MX")}`;
  if (card.unit === "hours") {
    return card.value >= 60 ? `${Math.round((card.value / 60) * 10) / 10} h` : `${Math.round(card.value)} min`;
  }
  return String(card.value);
}

function comparison(card: MetricCard): string {
  if (card.changePct == null) return card.previous == null ? "sin comparación" : "sin base previa";
  const sign = card.changePct > 0 ? "+" : "";
  return `${sign}${Math.round(card.changePct * 10) / 10}% vs periodo anterior`;
}

function CardView({ card }: { card: MetricCard }) {
  const tone = !card.available
    ? "text-muted-foreground"
    : card.changePct != null && card.changePct < 0
      ? "text-amber-600 dark:text-amber-400"
      : "text-emerald-600 dark:text-emerald-400";
  return (
    <article className="rounded-xl border bg-card p-4 shadow-sm">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{card.title}</p>
      <p className="mt-2 text-2xl font-semibold tabular-nums">{valueLabel(card)}</p>
      <p className={cn("mt-1 text-xs", tone)}>{card.available ? comparison(card) : card.reason}</p>
      <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{card.definition}</p>
      <p className="mt-2 text-xs font-medium text-brand-text">{card.action}</p>
      <p className="mt-2 text-[10px] text-muted-foreground">Fuente: {card.source}</p>
    </article>
  );
}

function MiniTable({ title, rows }: { title: string; rows: Array<Record<string, string | number | null>> }) {
  if (!rows.length) return null;
  const columns = Object.keys(rows[0]!);
  return (
    <div className="rounded-xl border bg-card p-4 shadow-sm">
      <h4 className="mb-2 text-sm font-semibold">{title}</h4>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="text-muted-foreground">
            <tr>{columns.map((column) => <th key={column} className="px-2 py-1 text-left font-medium">{column}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={index} className="border-t">
                {columns.map((column) => (
                  <td key={column} className="px-2 py-1 tabular-nums">{row[column] ?? "sin dato"}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * Fase 1 de analítica inmobiliaria: cada tarjeta responde una decisión y
 * muestra valor, comparación y acción. Datos protegidos por el endpoint.
 */
export function RealEstateSection({ period }: { period: string }) {
  const [data, setData] = useState<RealEstateAnalytics | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [targetMonth, setTargetMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [targetAmount, setTargetAmount] = useState("");
  const [targetAdvisor, setTargetAdvisor] = useState("");
  const [targetNotice, setTargetNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/analytics/real-estate?period=${period}`, { signal: controller.signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      setData((await response.json()) as RealEstateAnalytics);
    } catch (cause) {
      if ((cause as Error).name !== "AbortError") setError("No se pudo cargar la analítica inmobiliaria.");
    } finally {
      setLoading(false);
    }
    return () => controller.abort();
  }, [period]);

  useEffect(() => { void load(); }, [load]);

  async function saveTarget(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTargetNotice(null);
    const response = await fetch("/api/analytics/real-estate/targets", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        month: targetMonth,
        targetCents: Math.round(Number(targetAmount) * 100),
        userId: targetAdvisor || null,
      }),
    }).catch(() => null);
    if (!response?.ok) {
      setTargetNotice("No se pudo guardar la meta. Verifica el permiso y el monto.");
      return;
    }
    setTargetNotice("Meta guardada.");
    setTargetAmount("");
    void load();
  }

  if (loading && !data) return <p className="p-4 text-sm text-muted-foreground">Cargando analítica inmobiliaria…</p>;
  if (error) return <p className="p-4 text-sm text-amber-600">{error}</p>;
  if (!data) return null;

  const funnelRows = data.phase1.funnel.map((stage) => ({
    etapa: stage.stageName,
    leads: stage.leads,
    "conv. previa %": stage.conversionFromPreviousPct == null ? "sin dato" : Math.round(stage.conversionFromPreviousPct * 10) / 10,
    "días promedio": stage.avgDaysInStage ?? "sin dato",
  }));
  const sourceRows = data.phase1.sources.map((source) => ({
    fuente: source.source,
    leads: source.leads,
    cierres: source.wins,
    "cierre %": source.closeRatePct == null ? "sin dato" : Math.round(source.closeRatePct * 10) / 10,
  }));
  const advisorRows = data.phase1.advisors.map((advisor) => ({
    asesor: advisor.userName,
    leads: advisor.leads,
    visitas: advisor.visits,
    cierres: advisor.wins,
    "ingresos MXN": Math.round(advisor.revenueCents / 100),
  }));
  const alertRows = data.phase1.alerts.slice(0, 20).map((alert) => ({
    alerta: alert.label,
    id: alert.id,
    "días": alert.ageDays,
  }));
  const customerRows = data.phase2.customers.slice(0, 20).map((customer) => ({
    cliente: customer.name,
    compras: customer.purchases,
    rentas: customer.rentals,
    "valor MXN": Math.round(customer.lifetimeValueCents / 100),
    segmento: customer.segment,
    prioridad: customer.priority ? "sí" : "no",
  }));
  const rentalRows = data.phase2.rentals.customers.slice(0, 20).map((rental) => ({
    contrato: rental.contractId,
    "renta MXN": Math.round(rental.monthlyRentCents / 100),
    vencimiento: rental.endDate ? new Date(rental.endDate).toLocaleDateString("es-MX") : "sin fecha",
    riesgo: rental.risk ? "alto" : "bajo",
  }));
  const priceRows = data.phase3.priceVsClose.slice(0, 20).map((row) => ({
    "tipo|zona": row.group,
    "lista MXN": Math.round(row.avgAskingCents / 100),
    "cierre MXN": Math.round(row.avgClosedCents / 100),
    "descuento %": row.avgDiscountPct == null ? "sin dato" : Math.round(row.avgDiscountPct * 10) / 10,
  }));
  const marketRows = data.phase3.daysOnMarket.slice(0, 20).map((row) => ({
    propiedad: row.name,
    zona: row.zone ?? "sin zona",
    "días": row.days,
    "promedio zona": row.zoneAvgDays ?? "sin dato",
    sobreprecio: row.overpricedSignal ? "señal" : "no",
  }));
  const profitabilityRows = data.phase3.operations.slice(0, 20).map((row) => ({
    propiedad: row.propertyName,
    "comisión MXN": Math.round(row.revenueCents / 100),
    "costo MXN": Math.round(row.costCents / 100),
    "neta MXN": Math.round(row.netCommissionCents / 100),
  }));
  const forecastRows = data.phase4.forecast.map((row) => ({
    mes: row.month,
    "base MXN": Math.round(row.baseCents / 100),
    "bajo MXN": Math.round(row.lowCents / 100),
    "alto MXN": Math.round(row.highCents / 100),
    "meta MXN": row.targetCents == null ? "sin meta" : Math.round(row.targetCents / 100),
  }));
  const goalRows = data.phase4.goals.map((row) => ({
    alcance: row.scope,
    mes: row.month,
    "meta MXN": Math.round(row.targetCents / 100),
    "proyectado MXN": Math.round(row.projectedCents / 100),
    "avance %": row.projectedPct == null ? "sin dato" : Math.round(row.projectedPct * 10) / 10,
  }));
  const scoreRows = data.phase5.followUpToday.map((row) => ({
    lead: row.leadId,
    "prob %": Math.round(row.probability * 100),
    "valor esperado MXN": Math.round(row.expectedValueCents / 100),
    visitas: row.hasVisit ? "sí" : "no",
    oferta: row.hasOffer ? "sí" : "no",
  }));
  const recommendationRows = data.phase5.recommendations.slice(0, 20).map((row) => ({
    cliente: row.contactId,
    propiedad: row.propertyName,
    puntaje: row.score,
    razon: row.reason,
  }));
  const experimentRows = data.phase6.experiments.flatMap((experiment) => experiment.variants.map((variant) => ({
    experimento: experiment.name,
    variante: variant.label,
    muestras: variant.samples,
    "tasa %": variant.ratePct == null ? "sin dato" : Math.round(variant.ratePct * 10) / 10,
    "lift %": variant.liftPct == null ? "sin dato" : Math.round(variant.liftPct * 10) / 10,
    aviso: experiment.warning ?? "muestra suficiente",
  })));
  const qualityRows = data.phase7.quality.map((issue) => ({
    campo: issue.field,
    vacios: issue.missing,
    total: issue.total,
    "vacios %": issue.missingPct == null ? "sin dato" : Math.round(issue.missingPct * 10) / 10,
    duplicados: issue.duplicates,
  }));
  const driftRows = data.phase7.drift.map((point) => ({
    mes: point.month,
    muestras: point.samples,
    "acierto %": point.accuracyPct ?? "sin dato",
    "predicho %": point.predictedAvgPct ?? "sin dato",
    "desviacion pp": point.driftPct ?? "sin dato",
  }));
  const versionRows = data.phase7.versions.map((version) => ({
    modelo: version.name,
    version: version.version,
    estado: version.status,
    entrenado: version.trainedAt ? new Date(version.trainedAt).toLocaleDateString("es-MX") : "sin fecha",
  }));

  return (
    <div className="space-y-4 p-4 sm:p-5">
      <p className="text-xs text-muted-foreground">
        Ventana: {new Date(data.window.from).toLocaleDateString("es-MX")} – {new Date(data.window.to).toLocaleDateString("es-MX")}
        {!data.scope.admin ? " · vista de asesor (solo lo asignado)" : " · vista de administración"}
      </p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {data.cards.map((card) => <CardView key={card.id} card={card} />)}
      </div>
      <MiniTable title="Embudo por etapas" rows={funnelRows} />
      <MiniTable title="Leads por fuente y tasa de cierre" rows={sourceRows} />
      <MiniTable title="Rendimiento por asesor" rows={advisorRows} />
      <MiniTable title="Alertas operativas" rows={alertRows} />
      <MiniTable title="Valor del cliente y segmentación" rows={customerRows} />
      <MiniTable title="Cartera de rentas" rows={rentalRows} />
      <MiniTable title="Lista vs cierre por tipo y zona" rows={priceRows} />
      <MiniTable title="Días en mercado y señal de sobreprecio" rows={marketRows} />
      <MiniTable title="Rentabilidad por operación" rows={profitabilityRows} />
      <MiniTable title="Pronóstico con rango de incertidumbre" rows={forecastRows} />
      <MiniTable title="Meta vs avance proyectado" rows={goalRows} />
      {data.scope.admin && (
        <form onSubmit={saveTarget} className="flex flex-wrap items-end gap-2 rounded-xl border bg-card p-4 shadow-sm">
          <label className="space-y-1 text-xs">
            <span className="block font-medium">Mes de la meta</span>
            <input type="month" required value={targetMonth} onChange={(event) => setTargetMonth(event.target.value)} className="h-9 rounded-md border bg-background px-2" />
          </label>
          <label className="space-y-1 text-xs">
            <span className="block font-medium">Alcance</span>
            <select value={targetAdvisor} onChange={(event) => setTargetAdvisor(event.target.value)} className="h-9 rounded-md border bg-background px-2">
              <option value="">Equipo</option>
              {data.phase1.advisors.map((advisor) => <option key={advisor.userId} value={advisor.userId}>{advisor.userName}</option>)}
            </select>
          </label>
          <label className="space-y-1 text-xs">
            <span className="block font-medium">Meta MXN</span>
            <input type="number" min="1" step="1" required value={targetAmount} onChange={(event) => setTargetAmount(event.target.value)} className="h-9 w-32 rounded-md border bg-background px-2" />
          </label>
          <button type="submit" className="h-9 rounded-md bg-primary px-3 text-xs font-semibold text-primary-foreground">Guardar meta</button>
          {targetNotice && <span role="status" className="text-xs text-muted-foreground">{targetNotice}</span>}
        </form>
      )}
      <MiniTable title="A qué lead dar seguimiento hoy" rows={scoreRows} />
      <MiniTable title="Recomendación de propiedades" rows={recommendationRows} />
      <MiniTable title="Experimentos y tamaño de muestra" rows={experimentRows} />
      <MiniTable title="Calidad de datos" rows={qualityRows} />
      <MiniTable title="Deriva de predicciones" rows={driftRows} />
      <MiniTable title="Versiones de modelos" rows={versionRows} />
      <p className="rounded-lg border bg-card p-4 text-xs text-muted-foreground">{data.phase7.retrainPlan}</p>
    </div>
  );
}
