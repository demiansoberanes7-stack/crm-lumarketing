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
  const [modelName, setModelName] = useState("score_cierre");
  const [modelVersion, setModelVersion] = useState("");
  const [selectedModelVersionId, setSelectedModelVersionId] = useState("");
  const [modelNotice, setModelNotice] = useState<string | null>(null);
  const [experimentName, setExperimentName] = useState("");
  const [experimentMetric, setExperimentMetric] = useState("cierre");
  const [controlText, setControlText] = useState("");
  const [variantText, setVariantText] = useState("");
  const [variantType, setVariantType] = useState("mensaje_whatsapp");
  const [selectedExperimentId, setSelectedExperimentId] = useState("");
  const [selectedVariantId, setSelectedVariantId] = useState("");
  const [experimentEntityId, setExperimentEntityId] = useState("");
  const [experimentOutcome, setExperimentOutcome] = useState("");
  const [experimentNotice, setExperimentNotice] = useState<string | null>(null);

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

  async function createExperiment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setExperimentNotice(null);
    const response = await fetch("/api/analytics/real-estate/experiments", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        action: "create",
        name: experimentName,
        metric: experimentMetric,
        variants: [
          { label: "Control", config: { type: variantType, content: controlText }, isControl: true },
          { label: "Variante", config: { type: variantType, content: variantText }, isControl: false },
        ],
      }),
    }).catch(() => null);
    const body = response ? await response.json().catch(() => null) : null;
    if (!response?.ok) {
      setExperimentNotice(body?.error?.message ?? "No se pudo crear el experimento.");
      return;
    }
    setSelectedExperimentId(body.experimentId);
    const treatment = (body.variants as Array<{ id: string; isControl: boolean }> | undefined)?.find((variant) => !variant.isControl);
    if (treatment) setSelectedVariantId(treatment.id);
    setExperimentNotice("Experimento creado. Registra cada asignación y su resultado.");
    void load();
  }

  async function assignExperiment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setExperimentNotice(null);
    const response = await fetch("/api/analytics/real-estate/experiments", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        action: "assign",
        experimentId: selectedExperimentId,
        variantId: selectedVariantId,
        entityType: "lead",
        entityId: experimentEntityId,
      }),
    }).catch(() => null);
    const assignmentBody = response ? await response.json().catch(() => null) : null;
    const alreadyAssigned = response?.status === 409 && assignmentBody?.error?.code === "already_assigned";
    if (!response?.ok && !(alreadyAssigned && experimentOutcome !== "")) {
      const body = assignmentBody;
      setExperimentNotice(body?.error?.message ?? "No se pudo registrar la asignación.");
      return;
    }
    if (experimentOutcome !== "") {
      const outcomeResponse = await fetch("/api/analytics/real-estate/experiments", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "record_outcome",
          experimentId: selectedExperimentId,
          variantId: selectedVariantId,
          entityType: "lead",
          entityId: experimentEntityId,
          outcome: experimentOutcome === "true",
        }),
      }).catch(() => null);
      if (!outcomeResponse?.ok) {
        setExperimentNotice(assignmentBody?.error?.message ?? "La asignación quedó registrada; no se pudo guardar el resultado.");
        return;
      }
    }
    setExperimentNotice(alreadyAssigned ? "Resultado actualizado en la asignación existente." : experimentOutcome === "" ? "Asignación registrada; pendiente de resultado." : "Asignación y resultado registrados.");
    setExperimentEntityId("");
    void load();
  }

  async function registerModelVersion(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setModelNotice(null);
    const response = await fetch("/api/analytics/real-estate/models", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        action: "register_version",
        name: modelName,
        version: modelVersion,
        trainedAt: new Date().toISOString(),
        metrics: { source: "manual_registration" },
        status: "activo",
      }),
    }).catch(() => null);
    const body = response ? await response.json().catch(() => null) : null;
    if (!response?.ok) {
      setModelNotice(body?.error?.message ?? "No se pudo registrar la versión.");
      return;
    }
    setSelectedModelVersionId(body.modelVersionId);
    setModelNotice("Versión registrada.");
    void load();
  }

  async function logCurrentPredictions() {
    if (!selectedModelVersionId) {
      setModelNotice("Selecciona una versión del modelo.");
      return;
    }
    const predictions = data?.phase5.scoredLeads.slice(0, 100).map((lead) => ({
      entityType: "lead",
      entityId: lead.leadId,
      probability: lead.probability,
    })) ?? [];
    if (!predictions.length) {
      setModelNotice("No hay predicciones que registrar.");
      return;
    }
    const response = await fetch("/api/analytics/real-estate/models", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "log_predictions", modelVersionId: selectedModelVersionId, predictions }),
    }).catch(() => null);
    const body = response ? await response.json().catch(() => null) : null;
    setModelNotice(response?.ok ? `Predicciones registradas: ${body.recorded}/${body.requested}.` : "No se pudieron registrar las predicciones.");
    if (response?.ok) void load();
  }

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
    tipo: row.type,
    zona: row.zone ?? "sin zona",
    "días": row.days,
    "promedio tipo/zona": row.zoneAvgDays ?? "sin dato",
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
    cierres: row.baseWins,
    "cierres rango": `${row.lowWins}–${row.highWins}`,
    leads: row.baseLeads,
    visitas: row.baseVisits,
    "meta MXN": row.targetCents == null ? "sin meta" : Math.round(row.targetCents / 100),
  }));
  const goalRows = data.phase4.goals.map((row) => ({
    alcance: row.scope,
    mes: row.month,
    "meta MXN": Math.round(row.targetCents / 100),
    "proyectado MXN": Math.round(row.projectedCents / 100),
    "avance %": row.projectedPct == null ? "sin dato" : Math.round(row.projectedPct * 10) / 10,
  }));
  const advisorForecastRows = data.phase4.advisorForecasts.flatMap((advisor) => {
    const name = data.phase1.advisors.find((item) => item.userId === advisor.userId)?.userName ?? "Asesor";
    return advisor.forecast.map((point) => ({
      asesor: name,
      mes: point.month,
      cierres: point.baseWins,
      "ingresos MXN": `${Math.round(point.lowCents / 100)}–${Math.round(point.highCents / 100)}`,
      "meta MXN": point.targetCents == null ? "sin meta" : Math.round(point.targetCents / 100),
      "avance %": point.projectedPct == null ? "sin dato" : Math.round(point.projectedPct * 10) / 10,
    }));
  });
  const seasonRows = data.phase4.seasonality.map((row) => ({
    mes: row.month,
    ingresos: row.revenueFactor,
    cierres: row.winsFactor,
    leads: row.leadsFactor,
    visitas: row.visitsFactor,
    muestras: row.samples,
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
    contenido: JSON.stringify(variant.config),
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
      <MiniTable title="Meta vs avance proyectado (equipo)" rows={goalRows} />
      <MiniTable title="Meta vs avance proyectado por asesor" rows={advisorForecastRows} />
      <MiniTable title="Estacionalidad observada por mes" rows={seasonRows} />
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
      {data.scope.admin && (
        <div className="grid gap-4 rounded-xl border bg-card p-4 shadow-sm lg:grid-cols-2">
          <form onSubmit={createExperiment} className="space-y-2">
            <h4 className="text-sm font-semibold">Crear prueba controlada</h4>
            <input required value={experimentName} onChange={(event) => setExperimentName(event.target.value)} placeholder="Nombre del experimento" className="h-9 w-full rounded-md border bg-background px-2 text-xs" />
            <select value={experimentMetric} onChange={(event) => setExperimentMetric(event.target.value)} className="h-9 w-full rounded-md border bg-background px-2 text-xs">
              <option value="cierre">Cierre</option><option value="respuesta">Primera respuesta</option><option value="visita">Visita registrada</option><option value="ingreso">Ingreso</option>
            </select>
            <select value={variantType} onChange={(event) => setVariantType(event.target.value)} className="h-9 w-full rounded-md border bg-background px-2 text-xs">
              <option value="mensaje_whatsapp">Mensaje de WhatsApp</option><option value="horario_envio">Horario de envío</option><option value="descripcion_propiedad">Descripción de propiedad</option><option value="foto_propiedad">Foto de propiedad</option>
            </select>
            <textarea value={controlText} onChange={(event) => setControlText(event.target.value)} placeholder="Contenido/control (texto o referencia)" className="min-h-16 w-full rounded-md border bg-background p-2 text-xs" />
            <textarea value={variantText} onChange={(event) => setVariantText(event.target.value)} placeholder="Contenido/variante" className="min-h-16 w-full rounded-md border bg-background p-2 text-xs" />
            <button type="submit" className="h-9 rounded-md bg-primary px-3 text-xs font-semibold text-primary-foreground">Crear experimento</button>
          </form>
          <form onSubmit={assignExperiment} className="space-y-2">
            <h4 className="text-sm font-semibold">Registrar asignación y resultado</h4>
            <select required value={selectedExperimentId} onChange={(event) => { setSelectedExperimentId(event.target.value); setSelectedVariantId(""); }} className="h-9 w-full rounded-md border bg-background px-2 text-xs">
              <option value="">Experimento</option>{data.phase6.experiments.map((experiment) => <option key={experiment.experimentId} value={experiment.experimentId}>{experiment.name}</option>)}
            </select>
            <select required value={selectedVariantId} onChange={(event) => setSelectedVariantId(event.target.value)} className="h-9 w-full rounded-md border bg-background px-2 text-xs">
              <option value="">Variante</option>{data.phase6.experiments.find((experiment) => experiment.experimentId === selectedExperimentId)?.variants.map((variant) => <option key={variant.variantId} value={variant.variantId}>{variant.label}{variant.isControl ? " · control" : ""}</option>)}
            </select>
            <input required value={experimentEntityId} onChange={(event) => setExperimentEntityId(event.target.value)} placeholder="ID del lead" className="h-9 w-full rounded-md border bg-background px-2 text-xs" />
            <select value={experimentOutcome} onChange={(event) => setExperimentOutcome(event.target.value)} className="h-9 w-full rounded-md border bg-background px-2 text-xs">
              <option value="">Pendiente de resultado</option><option value="true">Conversión lograda</option><option value="false">Sin conversión</option>
            </select>
            <button type="submit" className="h-9 rounded-md border px-3 text-xs font-semibold">Guardar asignación</button>
          </form>
          {experimentNotice && <p role="status" className="text-xs text-muted-foreground lg:col-span-2">{experimentNotice}</p>}
        </div>
      )}
      <MiniTable title="Calidad de datos" rows={qualityRows} />
      <MiniTable title="Deriva de predicciones" rows={driftRows} />
      <MiniTable title="Versiones de modelos" rows={versionRows} />
      {data.scope.admin && (
        <div className="grid gap-3 rounded-xl border bg-card p-4 shadow-sm lg:grid-cols-2">
          <form onSubmit={registerModelVersion} className="flex flex-wrap items-end gap-2">
            <label className="space-y-1 text-xs">
              <span className="block font-medium">Nombre del modelo</span>
              <input required value={modelName} onChange={(event) => setModelName(event.target.value)} className="h-9 rounded-md border bg-background px-2" />
            </label>
            <label className="space-y-1 text-xs">
              <span className="block font-medium">Versión</span>
              <input required value={modelVersion} onChange={(event) => setModelVersion(event.target.value)} placeholder="rule-logistic-v2" className="h-9 rounded-md border bg-background px-2" />
            </label>
            <button type="submit" className="h-9 rounded-md bg-primary px-3 text-xs font-semibold text-primary-foreground">Registrar versión</button>
          </form>
          <div className="flex flex-wrap items-end gap-2">
            <label className="space-y-1 text-xs">
              <span className="block font-medium">Versión para registrar predicciones</span>
              <select value={selectedModelVersionId} onChange={(event) => setSelectedModelVersionId(event.target.value)} className="h-9 rounded-md border bg-background px-2">
                <option value="">Selecciona versión</option>
                {data.phase7.versions.map((version) => <option key={version.id} value={version.id}>{version.name} · {version.version}</option>)}
              </select>
            </label>
            <button type="button" onClick={() => void logCurrentPredictions()} className="h-9 rounded-md border px-3 text-xs font-semibold">Registrar hasta 100 predicciones</button>
          </div>
          {modelNotice && <p role="status" className="text-xs text-muted-foreground lg:col-span-2">{modelNotice}</p>}
        </div>
      )}
      <p className="rounded-lg border bg-card p-4 text-xs text-muted-foreground">{data.phase7.retrainPlan}</p>
    </div>
  );
}
