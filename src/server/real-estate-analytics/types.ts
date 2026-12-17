export type Period = "30d" | "90d" | "1y";

/** Alcance de la vista: administración ve todo; asesor solo lo asignado. */
export type Scope = { userId: string; admin: boolean };

export type Window = {
  from: Date;
  to: Date;
  prevFrom: Date;
  prevTo: Date;
  days: number;
};

export type Unit = "count" | "percent" | "currency" | "hours" | "days" | "ratio";

/**
 * Tarjeta observable: valor, comparación con el periodo anterior y acción.
 * `available:false` nunca se presenta como 0: lleva una razón explícita.
 */
export type MetricCard = {
  id: string;
  title: string;
  definition: string;
  decision: string;
  value: number | null;
  unit: Unit;
  previous: number | null;
  changePct: number | null;
  action: string;
  available: boolean;
  reason?: string;
  source: string;
  phase: number;
};

export type StageEventRow = {
  leadId: string;
  stageId: string | null;
  stageName: string;
  stageKind: string;
  stagePosition: number;
  occurredAt: Date;
  advisorId: string | null;
};

export type SourceLeadRow = {
  leadId: string;
  source: string | null;
  channel: string | null;
  won: string | null;
  amountCents: number | null;
  advisorId: string | null;
};

export type ConversationRow = {
  conversationId: string;
  channel: string;
  firstInboundAt: Date | null;
  firstResponseAt: Date | null;
  won: string | null;
  advisorId: string | null;
};

export type AdvisorRow = {
  userId: string;
  userName: string;
  leads: number;
  visits: number;
  wins: number;
  revenueCents: number;
  commissionCents: number;
};

export type AlertRow = {
  kind: "lead_sin_seguimiento" | "visita_sin_resultado" | "propiedad_sin_actividad";
  id: string;
  label: string;
  ageDays: number;
  advisorId: string | null;
};

export type Phase1Data = {
  funnel: Array<{
    stageId: string;
    stageName: string;
    stageKind: string;
    leads: number;
    conversionFromPreviousPct: number | null;
    avgDaysInStage: number | null;
  }>;
  sources: Array<{
    source: string;
    leads: number;
    wins: number;
    closeRatePct: number | null;
    revenueCents: number;
  }>;
  response: {
    answered: number;
    unanswered: number;
    medianMinutes: number | null;
    withinHourPct: number | null;
    wonWithinHour: number;
    wonAfterHour: number;
  };
  advisors: AdvisorRow[];
  alerts: AlertRow[];
};

export type RealEstateAnalytics = {
  period: Period;
  window: Window;
  scope: Scope;
  generatedAt: string;
  cards: MetricCard[];
  phase1: Phase1Data;
  limitations: string[];
};
