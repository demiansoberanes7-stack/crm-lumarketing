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
