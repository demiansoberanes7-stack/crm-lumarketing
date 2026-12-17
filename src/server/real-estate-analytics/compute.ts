import { safePercent } from "@/server/metrics/compute";
import type {
  AdvisorRow,
  AlertRow,
  ConversationRow,
  MetricCard,
  Phase1Data,
  Period,
  SourceLeadRow,
  StageEventRow,
  Window,
} from "./types";

const DAY_MS = 86_400_000;

export function buildWindow(period: Period, now = new Date()): Window {
  const days = period === "30d" ? 30 : period === "90d" ? 90 : 365;
  const to = new Date(now);
  const from = new Date(to.getTime() - days * DAY_MS);
  const prevTo = new Date(from.getTime());
  const prevFrom = new Date(prevTo.getTime() - days * DAY_MS);
  return { from, to, prevFrom, prevTo, days };
}

export function changePct(current: number | null, previous: number | null): number | null {
  if (current == null || previous == null || previous <= 0) return null;
  return ((current - previous) / previous) * 100;
}

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/**
 * Embudo por etapas. Cuenta leads distintos que alcanzaron cada etapa y
 * calcula conversión respecto a la etapa inmediatamente anterior por
 * `position`. La permanencia se reconstruye con el siguiente evento del mismo
 * lead; es media, no mediana, para que la acción sugerida sea explicable.
 */
export function buildFunnel(events: StageEventRow[]): Phase1Data["funnel"] {
  const byStage = new Map<string, StageEventRow[]>();
  for (const event of events) {
    const key = event.stageId ?? "sin_etapa";
    const bucket = byStage.get(key) ?? [];
    bucket.push(event);
    byStage.set(key, bucket);
  }
  const byLead = new Map<string, StageEventRow[]>();
  for (const event of events) {
    const bucket = byLead.get(event.leadId) ?? [];
    bucket.push(event);
    byLead.set(event.leadId, bucket);
  }
  const durations = new Map<string, number[]>();
  for (const leadEvents of byLead.values()) {
    const sorted = [...leadEvents].sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
    for (let index = 0; index < sorted.length - 1; index++) {
      const current = sorted[index]!;
      const next = sorted[index + 1]!;
      const days = (next.occurredAt.getTime() - current.occurredAt.getTime()) / DAY_MS;
      const bucket = durations.get(current.stageId ?? "sin_etapa") ?? [];
      bucket.push(Math.max(0, days));
      durations.set(current.stageId ?? "sin_etapa", bucket);
    }
  }
  const stages = [...byStage.entries()]
    .map(([stageId, stageEvents]) => {
      const sample = stageEvents[0]!;
      const values = durations.get(stageId) ?? [];
      return {
        stageId,
        stageName: sample.stageName,
        stageKind: sample.stageKind,
        stagePosition: sample.stagePosition,
        leads: new Set(stageEvents.map((event) => event.leadId)).size,
        avgDaysInStage: values.length
          ? Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10) / 10
          : null,
      };
    })
    .sort((a, b) => a.stagePosition - b.stagePosition);

  return stages.map((stage, index) => {
    const previous = index > 0 ? stages[index - 1]! : null;
    return {
      stageId: stage.stageId,
      stageName: stage.stageName,
      stageKind: stage.stageKind,
      leads: stage.leads,
      conversionFromPreviousPct: previous ? safePercent(stage.leads, previous.leads) : null,
      avgDaysInStage: stage.avgDaysInStage,
    };
  });
}

/** Tasa de cierre por fuente: ganados ÷ leads de esa fuente. */
export function buildSourceCloseRates(leads: SourceLeadRow[]) {
  const groups = new Map<string, SourceLeadRow[]>();
  for (const lead of leads) {
    const key = lead.source ?? lead.channel ?? "sin_fuente";
    const bucket = groups.get(key) ?? [];
    bucket.push(lead);
    groups.set(key, bucket);
  }
  return [...groups.entries()]
    .map(([source, rows]) => {
      const wins = rows.filter((row) => row.won === "won").length;
      return {
        source,
        leads: rows.length,
        wins,
        closeRatePct: safePercent(wins, rows.length),
        revenueCents: rows.reduce((sum, row) => sum + (row.amountCents ?? 0), 0),
      };
    })
    .sort((a, b) => b.leads - a.leads);
}

/** Primera respuesta: se mide desde el primer mensaje entrante, no desde la creación. */
export function buildResponseSummary(rows: ConversationRow[]) {
  const minutes: number[] = [];
  let withinHour = 0;
  let wonWithinHour = 0;
  let wonAfterHour = 0;
  let answered = 0;
  for (const row of rows) {
    if (!row.firstInboundAt || !row.firstResponseAt) continue;
    const diff = row.firstResponseAt.getTime() - row.firstInboundAt.getTime();
    if (diff < 0) continue;
    const value = diff / 60_000;
    minutes.push(value);
    answered++;
      if (value <= 60) {
        withinHour++;
        if (row.won === "won") wonWithinHour++;
      } else if (row.won === "won") {
        wonAfterHour++;
      }
  }
  const unanswered = rows.filter((row) => row.firstInboundAt && !row.firstResponseAt).length;
  return {
    answered,
    unanswered,
    medianMinutes: median(minutes),
    withinHourPct: safePercent(withinHour, answered),
    wonWithinHour,
    wonAfterHour,
  };
}

/** Tarjetas por asesor. Administración ve el comparativo; asesor, solo su fila. */
export function buildAdvisorScorecards(rows: AdvisorRow[], commissions: Map<string, number>): AdvisorRow[] {
  return rows.map((row) => ({
    ...row,
    commissionCents: commissions.get(row.userId) ?? row.commissionCents,
  }));
}

export function buildAlerts(rows: AlertRow[]): AlertRow[] {
  return [...rows].sort((a, b) => b.ageDays - a.ageDays);
}

/** Convierte un valor en tarjeta con comparación y acción sugerida. */
export function card(input: Omit<MetricCard, "changePct">): MetricCard {
  return { ...input, changePct: changePct(input.value, input.previous) };
}

export function pct(value: number | null): string {
  return value == null ? "sin dato" : `${Math.round(value * 10) / 10}%`;
}

export function money(cents: number | null): string {
  if (cents == null) return "sin dato";
  return `$${Math.round(cents / 100).toLocaleString("es-MX")}`;
}

/** Fase 2 — valor del cliente. El valor es estimado: comisión + rentas anualizadas. */
export function buildCustomerValues(
  rows: import("./types").CustomerValueRow[],
  now = new Date(),
  highValueThresholdCents?: number
): import("./types").CustomerValue[] {
  const positive = rows.map((row) => row.purchaseCents + row.commissionCents + row.mrrCents * 12)
    .filter((value) => value > 0)
    .sort((a, b) => a - b);
  const threshold = highValueThresholdCents ?? (positive.length
    ? positive[Math.min(positive.length - 1, Math.floor(positive.length * 0.75))]!
    : 0);
  return rows
    .map((row) => {
      const lifetimeValueCents = row.purchaseCents + row.commissionCents + row.mrrCents * 12;
      const dormant = row.lastActivityAt != null
        ? now.getTime() - row.lastActivityAt.getTime() > 90 * DAY_MS
        : false;
      const segment = dormant && lifetimeValueCents > 0
        ? "dormido_potencial"
        : row.purchases >= 2
          ? "inversionista_recurrente"
          : lifetimeValueCents >= threshold && threshold > 0
            ? "alto_valor"
            : "estandar";
      return {
        ...row,
        lifetimeValueCents,
        segment,
        priority: segment === "alto_valor" || segment === "dormido_potencial",
      } as import("./types").CustomerValue;
    })
    .sort((a, b) => b.lifetimeValueCents - a.lifetimeValueCents);
}

/** Fase 2 — cartera de rentas: MRR, vencimientos y riesgo de no renovación. */
export function buildRentalPortfolio(
  rows: import("./types").RentalRow[],
  now = new Date()
): import("./types").RentalPortfolio {
  const active = rows.filter((row) => row.status === "vigente");
  const soon = active.filter((row) => {
    if (!row.endDate) return false;
    const diff = new Date(row.endDate).getTime() - now.getTime();
    return diff >= 0 && diff <= 60 * DAY_MS;
  });
  const customers = active.map((row) => {
    const paymentAge = row.lastPaymentAt ? now.getTime() - row.lastPaymentAt.getTime() : Infinity;
    const expiring = soon.some((item) => item.contractId === row.contractId);
    return {
      contractId: row.contractId,
      contactId: row.contactId,
      monthlyRentCents: row.monthlyRentCents,
      endDate: row.endDate ?? null,
      risk: expiring && paymentAge > 45 * DAY_MS,
    };
  });
  return {
    activeContracts: active.length,
    mrrCents: active.reduce((sum, row) => sum + row.monthlyRentCents, 0),
    expiringSoon: soon.length,
    renewalRisk: customers.filter((item) => item.risk).length,
    customers,
  };
}

/** Fase 3 — precio de lista contra precio de cierre, agrupado por tipo y zona. */
export function buildPriceVsClose(
  offers: import("./types").ClosedOfferRow[]
): import("./types").Phase3Data["priceVsClose"] {
  const groups = new Map<string, import("./types").ClosedOfferRow[]>();
  for (const offer of offers) {
    const key = `${offer.type}|${offer.zone ?? "sin_zona"}`;
    const bucket = groups.get(key) ?? [];
    bucket.push(offer);
    groups.set(key, bucket);
  }
  return [...groups.entries()].map(([group, rows]) => {
    const withClose = rows.filter((row) => row.closedCents != null);
    const avgAsking = rows.reduce((sum, row) => sum + row.askingCents, 0) / rows.length;
    const avgClosed = withClose.length
      ? withClose.reduce((sum, row) => sum + (row.closedCents ?? 0), 0) / withClose.length
      : 0;
    return {
      group,
      samples: rows.length,
      avgAskingCents: Math.round(avgAsking),
      avgClosedCents: Math.round(avgClosed),
      avgDiscountPct: withClose.length && avgAsking > 0 ? safePercent(avgAsking - avgClosed, avgAsking) : null,
    };
  });
}

/** Fase 3 — días en mercado y señal de sobreprecio frente al promedio de la zona. */
export function buildDaysOnMarket(
  properties: import("./types").PropertyRow[],
  now = new Date()
): import("./types").Phase3Data["daysOnMarket"] {
  const zoneDays = new Map<string, number[]>();
  for (const property of properties) {
    const key = property.zone ?? "sin_zona";
    const bucket = zoneDays.get(key) ?? [];
    bucket.push((now.getTime() - property.createdAt.getTime()) / DAY_MS);
    zoneDays.set(key, bucket);
  }
  return properties.map((property) => {
    const days = Math.max(0, Math.round((now.getTime() - property.createdAt.getTime()) / DAY_MS));
    const values = zoneDays.get(property.zone ?? "sin_zona") ?? [];
    const zoneAvg = values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
    return {
      propertyId: property.id,
      name: property.name,
      zone: property.zone,
      days,
      zoneAvgDays: zoneAvg == null ? null : Math.round(zoneAvg),
      overpricedSignal: property.status === "disponible" && zoneAvg != null && days > zoneAvg * 1.3,
    };
  }).sort((a, b) => b.days - a.days);
}

/** Fase 3 — precio por m² contra la mediana del propio inventario. */
export function buildPricePerM2(
  properties: import("./types").PropertyRow[]
): import("./types").Phase3Data["pricePerM2"] {
  const groups = new Map<string, number[]>();
  for (const property of properties) {
    if (!property.surfaceM2 || property.surfaceM2 <= 0) continue;
    const key = `${property.zone ?? "sin_zona"}|${property.type}`;
    const bucket = groups.get(key) ?? [];
    bucket.push(property.priceCents / property.surfaceM2);
    groups.set(key, bucket);
  }
  return [...groups.entries()].map(([key, values]) => {
    const [zone, type] = key.split("|");
    const sorted = [...values].sort((a, b) => a - b);
    return {
      zone: zone ?? null,
      type: type ?? "",
      samples: sorted.length,
      medianPricePerM2: Math.round(median(sorted) ?? 0),
    };
  });
}

/** Fase 3 — comisión neta: comisión estimada menos costos directos de la propiedad. */
export function buildOperationProfitability(
  offers: import("./types").ClosedOfferRow[]
): import("./types").Phase3Data["operations"] {
  return offers.map((offer) => {
    const revenueCents = Math.round(((offer.closedCents ?? 0) * offer.rateBps) / 10_000);
    return {
      offerId: offer.offerId,
      propertyName: offer.propertyName,
      revenueCents,
      costCents: offer.directCostCents,
      netCommissionCents: revenueCents - offer.directCostCents,
    };
  });
}

/** Fase 4 — promedio móvil simple + factor estacional, con rango de incertidumbre. */
export function buildForecast(
  history: import("./types").MonthlyPoint[],
  targets: import("./types").TargetRow[],
  now = new Date(),
  horizon = 3
): import("./types").Phase4Data {
  const sorted = [...history].sort((a, b) => a.month.localeCompare(b.month));
  const values = sorted.map((row) => row.revenueCents);
  const moving = values.map((_, index) => {
    const window = values.slice(Math.max(0, index - 2), index + 1);
    return window.reduce((sum, value) => sum + value, 0) / window.length;
  });

  const seasonBuckets = new Map<string, number[]>();
  sorted.forEach((row, index) => {
    const base = moving[index] ?? 0;
    if (base <= 0) return;
    const key = row.month.slice(5);
    const bucket = seasonBuckets.get(key) ?? [];
    bucket.push(row.revenueCents / base);
    seasonBuckets.set(key, bucket);
  });
  const seasonality = [...seasonBuckets.entries()].map(([month, ratios]) => ({
    month,
    factor: Math.round((ratios.reduce((sum, value) => sum + value, 0) / ratios.length) * 100) / 100,
    samples: ratios.length,
  }));

  const deviations = sorted
    .map((row, index) => {
      const base = moving[index] ?? 0;
      return base > 0 ? Math.abs(row.revenueCents - base) / base : null;
    })
    .filter((value): value is number => value != null);
  const mad = deviations.length
    ? deviations.reduce((sum, value) => sum + value, 0) / deviations.length
    : 0.3;
  const uncertainty = Math.max(0.1, Math.min(0.6, mad || 0.3));
  const base = moving.length ? moving[moving.length - 1]! : 0;

  const forecast = Array.from({ length: horizon }, (_, index) => {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + index + 1, 1));
    const month = date.toISOString().slice(0, 7);
    const factor = seasonality.find((item) => item.month === month.slice(5))?.factor ?? 1;
    const projected = Math.round(base * factor);
    const target = targets.find((item) => item.userId === null && item.month === month)?.targetCents ?? null;
    return {
      month,
      baseCents: projected,
      lowCents: Math.round(projected * (1 - uncertainty)),
      highCents: Math.round(projected * (1 + uncertainty)),
      targetCents: target,
      projectedPct: target && target > 0 ? safePercent(projected, target) : null,
    };
  });

  const goals = targets
    .filter((item) => forecast.some((point) => point.month === item.month))
    .map((item) => {
      const projected = forecast.find((point) => point.month === item.month)?.baseCents ?? 0;
      return {
        scope: item.userId ? ("asesor" as const) : ("equipo" as const),
        userId: item.userId,
        month: item.month,
        targetCents: item.targetCents,
        projectedCents: projected,
        projectedPct: safePercent(projected, item.targetCents),
      };
    });

  return {
    history: sorted,
    forecast,
    seasonality,
    goals,
    method: "media_movil_3 + factor_estacional + rango MAD; sin modelos complejos hasta mejora demostrable",
  };
}

/** Fase 5 — modelo transparente y auditable: regresión logística de factores observables. */
const SCORE_WEIGHTS = {
  intercept: -1.2,
  fastResponse: 0.8,
  hasVisit: 1.1,
  hasOffer: 0.9,
  stageEvents: 0.25,
  amount: 0.000002,
  stale: -0.3,
} as const;

function logistic(z: number): number {
  return 1 / (1 + Math.exp(-z));
}

export function scoreLeads(
  rows: import("./types").LeadFeatureRow[],
  now = new Date()
): import("./types").ScoredLead[] {
  return rows.map((row) => {
    const factors: Array<{ name: string; contribution: number }> = [];
    let z = SCORE_WEIGHTS.intercept;
    factors.push({ name: "base", contribution: SCORE_WEIGHTS.intercept });
    const add = (name: string, value: number) => {
      z += value;
      factors.push({ name, contribution: Math.round(value * 1000) / 1000 });
    };
    if (row.firstResponseMinutes != null && row.firstResponseMinutes <= 60) add("respuesta_en_1h", SCORE_WEIGHTS.fastResponse);
    if (row.hasVisit) add("visita_registrada", SCORE_WEIGHTS.hasVisit);
    if (row.hasOffer) add("oferta_registrada", SCORE_WEIGHTS.hasOffer);
    add("avance_etapas", Math.min(4, row.stageEvents) * SCORE_WEIGHTS.stageEvents);
    add("monto", Math.min(1, (row.amountCents ?? 0) * SCORE_WEIGHTS.amount));
    const ageDays = (now.getTime() - row.createdAt.getTime()) / DAY_MS;
    if (ageDays > 30) add("antiguedad", SCORE_WEIGHTS.stale);
    const probability = Math.round(logistic(z) * 1000) / 1000;
    const commission = Math.round(((row.amountCents ?? 0) * (row.rateBps ?? 0)) / 10_000);
    return { ...row, probability, factors, expectedValueCents: Math.round(probability * commission) };
  });
}

/** Regla simple de línea base: todos los leads con la tasa histórica global. */
export function evaluateModel(
  scored: import("./types").ScoredLead[],
  baselineRate: number | null
): import("./types").ModelEvaluation {
  const sampleSize = scored.length;
  if (!sampleSize || baselineRate == null) {
    return {
      baselineRate, scoredWinRate: null, topQuartileWinRate: null,
      baselineExpectedValue: null, scoredExpectedValue: null, liftPct: null,
      sampleSize, reliable: false,
    };
  }
  const wins = scored.filter((row) => row.won).length;
  const scoredWinRate = (wins / sampleSize) * 100;
  const sorted = [...scored].sort((a, b) => b.probability - a.probability);
  const topSize = Math.max(1, Math.ceil(sampleSize * 0.25));
  const top = sorted.slice(0, topSize);
  const topWins = top.filter((row) => row.won).length;
  const baselineExpectedValue = scored.reduce((sum, row) => {
    const commission = row.rateBps ? Math.round(((row.amountCents ?? 0) * row.rateBps) / 10_000) : 0;
    return sum + baselineRate * commission;
  }, 0) / 100;
  const scoredExpectedValue = scored.reduce((sum, row) => sum + row.expectedValueCents, 0);
  return {
    baselineRate: Math.round(baselineRate * 1000) / 1000,
    scoredWinRate: Math.round(scoredWinRate * 10) / 10,
    topQuartileWinRate: Math.round(safePercent(topWins, topSize) ?? 0),
    baselineExpectedValue: Math.round(baselineExpectedValue),
    scoredExpectedValue,
    liftPct: safePercent(scoredExpectedValue - baselineExpectedValue, baselineExpectedValue),
    sampleSize,
    reliable: sampleSize >= 100,
  };
}

/** Recomendación explicable por zona/tipo/precio, sin modelos ocultos. */
export function recommendProperties(
  clients: import("./types").CustomerValueRow[],
  properties: import("./types").PropertyRow[],
  maxPerClient = 3
): import("./types").PropertyRecommendation[] {
  const results: import("./types").PropertyRecommendation[] = [];
  for (const client of clients) {
    const candidates = properties
      .filter((property) => property.status === "disponible")
      .map((property) => {
        const idealPrice = client.mrrCents * 12 + client.purchaseCents;
        let score = 0;
        const reasons: string[] = [];
        if (property.priceCents > 0 && idealPrice > 0) {
          const ratio = idealPrice / property.priceCents;
          if (ratio >= 0.6 && ratio <= 1.5) {
            score += 2;
            reasons.push("precio acorde a su historial");
          }
        }
        if (client.rentals > 0 && property.operation === "renta") {
          score += 1;
          reasons.push("perfil de renta");
        }
        if (client.purchases > 0 && property.operation === "venta") {
          score += 1;
          reasons.push("perfil de compra");
        }
        return { property, score, reason: reasons.join(", ") || "sin señal suficiente" };
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, maxPerClient);
    for (const item of candidates) {
      results.push({
        contactId: client.contactId,
        propertyId: item.property.id,
        propertyName: item.property.name,
        score: item.score,
        reason: item.reason,
      });
    }
  }
  return results;
}

/** Fase 6 — resultados de experimentos con aviso explícito de muestra pequeña. */
export function analyzeExperiments(
  rows: import("./types").ExperimentAssignmentRow[],
  requiredPerVariant = 100
): import("./types").ExperimentResult[] {
  const byExperiment = new Map<string, import("./types").ExperimentAssignmentRow[]>();
  for (const row of rows) {
    const bucket = byExperiment.get(row.experimentId) ?? [];
    bucket.push(row);
    byExperiment.set(row.experimentId, bucket);
  }
  return [...byExperiment.entries()].map(([experimentId, assignments]) => {
    const sample = assignments[0]!;
    const byVariant = new Map<string, import("./types").ExperimentAssignmentRow[]>();
    for (const row of assignments) {
      const bucket = byVariant.get(row.variantId) ?? [];
      bucket.push(row);
      byVariant.set(row.variantId, bucket);
    }
    const control = [...byVariant.values()].find((group) => group.some((row) => row.isControl));
    const controlRate = control && control.length
      ? safePercent(control.filter((row) => row.outcome === true).length, control.length)
      : null;
    const variants = [...byVariant.entries()].map(([variantId, group]) => {
      const conversions = group.filter((row) => row.outcome === true).length;
      const ratePct = safePercent(conversions, group.length);
      const withCents = group.filter((row) => row.outcomeCents != null);
      return {
        label: group[0]!.label,
        samples: group.length,
        conversions,
        ratePct,
        avgOutcomeCents: withCents.length
          ? Math.round(withCents.reduce((sum, row) => sum + (row.outcomeCents ?? 0), 0) / withCents.length)
          : null,
        liftPct: controlRate != null && ratePct != null && controlRate > 0
          ? safePercent(ratePct - controlRate, controlRate)
          : null,
        variantId,
      };
    }).map(({ variantId: _variantId, ...rest }) => rest);
    const reliable = variants.every((variant) => variant.samples >= requiredPerVariant);
    return {
      experimentId,
      name: sample.experimentName,
      metric: sample.metric,
      variants,
      reliable,
      requiredPerVariant,
      warning: reliable
        ? null
        : `Muestra insuficiente: se requieren ${requiredPerVariant} asignaciones por variante antes de concluir.`,
    };
  });
}

/** Fase 7 — calidad de datos: campos vacíos y duplicados con consecuencia operativa. */
export function buildQualityReport(
  fields: Array<{ field: string; missing: number; total: number; duplicates?: number }>
): import("./types").QualityIssue[] {
  return fields.map((field) => ({
    field: field.field,
    missing: field.missing,
    total: field.total,
    missingPct: safePercent(field.missing, field.total),
    duplicates: field.duplicates ?? 0,
  }));
}

/** Fase 7 — seguimiento de acierto de las predicciones en el tiempo. */
export function buildPredictionDrift(
  logs: Array<{ predictedAt: Date; predictedProbability: number | null; outcome: boolean | null }>
): import("./types").DriftPoint[] {
  const byMonth = new Map<string, typeof logs>();
  for (const log of logs) {
    const month = log.predictedAt.toISOString().slice(0, 7);
    const bucket = byMonth.get(month) ?? [];
    bucket.push(log);
    byMonth.set(month, bucket);
  }
  return [...byMonth.entries()].map(([month, rows]) => {
    const resolved = rows.filter((row) => row.outcome != null);
    const accuracyPct = resolved.length
      ? safePercent(resolved.filter((row) => row.outcome).length, resolved.length)
      : null;
    const predicted = rows.filter((row) => row.predictedProbability != null);
    const predictedAvgPct = predicted.length
      ? predicted.reduce((sum, row) => sum + (row.predictedProbability ?? 0) * 100, 0) / predicted.length
      : null;
    return {
      month,
      samples: rows.length,
      accuracyPct: accuracyPct == null ? null : Math.round(accuracyPct * 10) / 10,
      predictedAvgPct: predictedAvgPct == null ? null : Math.round(predictedAvgPct * 10) / 10,
      driftPct: accuracyPct != null && predictedAvgPct != null
        ? Math.round((accuracyPct - predictedAvgPct) * 10) / 10
        : null,
    };
  }).sort((a, b) => a.month.localeCompare(b.month));
}

export function buildRetrainPlan(drift: import("./types").DriftPoint[], versionCount: number): string {
  if (!drift.length) return "Sin predicciones registradas: no hay evidencia para reentrenar.";
  if (drift.length < 3) return "Registrar al menos tres meses de predicciones antes de decidir un reentrenamiento.";
  const worst = [...drift].sort((a, b) => Math.abs(b.driftPct ?? 0) - Math.abs(a.driftPct ?? 0))[0];
  if (worst && Math.abs(worst.driftPct ?? 0) > 15) {
    return `Desviación alta en ${worst.month} (${worst.driftPct} pp): revisar datos y reentrenar la versión activa.`;
  }
  return versionCount === 0
    ? "Sin versiones registradas: crear la primera versión baseline antes de comparar."
    : "Desviación dentro de umbral: conservar la versión activa y revisar trimestralmente.";
}
