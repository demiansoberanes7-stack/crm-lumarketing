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

export type StageDefinition = { id: string; name: string; kind: string; position: number };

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
  won: boolean;
  amountCents: number | null;
  advisorId: string | null;
};

export type ConversationRow = {
  conversationId: string;
  channel: string;
  firstInboundAt: Date | null;
  firstResponseAt: Date | null;
  won: boolean;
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

export type CustomerValueRow = {
  contactId: string;
  name: string;
  zoneOfInterest: string | null;
  budget: string | null;
  purchases: number;
  purchaseCents: number;
  commissionCents: number;
  rentals: number;
  mrrCents: number;
  referrals: number;
  lastActivityAt: Date | null;
};

export type CustomerValue = CustomerValueRow & {
  lifetimeValueCents: number;
  segment: "alto_valor" | "inversionista_recurrente" | "dormido_potencial" | "estandar";
  priority: boolean;
};

export type RentalRow = {
  contractId: string;
  contactId: string | null;
  propertyId: string | null;
  monthlyRentCents: number;
  endDate: string | null;
  status: string;
  lastPaymentAt: Date | null;
};

export type RentalPortfolio = {
  activeContracts: number;
  mrrCents: number;
  expiringSoon: number;
  renewalRisk: number;
  customers: Array<{
    contractId: string;
    contactId: string | null;
    monthlyRentCents: number;
    endDate: string | null;
    risk: boolean;
  }>;
};

export type Phase2Data = {
  customers: CustomerValue[];
  rentals: RentalPortfolio;
};

export type PropertyRow = {
  id: string;
  name: string;
  type: string;
  zone: string | null;
  surfaceM2: number | null;
  operation: string | null;
  priceCents: number;
  status: string;
  createdAt: Date;
};

export type ClosedOfferRow = {
  offerId: string;
  propertyId: string;
  propertyName: string;
  type: string;
  zone: string | null;
  askingCents: number;
  closedCents: number | null;
  closedAt: Date | null;
  rateBps: number;
  directCostCents: number;
};

export type Phase3Data = {
  priceVsClose: Array<{
    group: string;
    samples: number;
    avgAskingCents: number;
    avgClosedCents: number;
    avgDiscountPct: number | null;
  }>;
  daysOnMarket: Array<{
    propertyId: string;
    name: string;
    type: string;
    zone: string | null;
    days: number;
    zoneAvgDays: number | null;
    overpricedSignal: boolean;
  }>;
  pricePerM2: Array<{
    zone: string | null;
    type: string;
    samples: number;
    medianPricePerM2: number | null;
  }>;
  operations: Array<{
    offerId: string;
    propertyName: string;
    revenueCents: number;
    costCents: number;
    netCommissionCents: number;
  }>;
};

export type MonthlyPoint = { month: string; userId: string | null; leads: number; visits: number; wins: number; revenueCents: number };
export type TargetRow = { userId: string | null; month: string; targetCents: number };
export type ForecastPoint = {
  month: string;
  baseCents: number;
  lowCents: number;
  highCents: number;
  baseWins: number;
  lowWins: number;
  highWins: number;
  baseLeads: number;
  baseVisits: number;
  targetCents: number | null;
  projectedPct: number | null;
};
export type Phase4Data = {
  history: MonthlyPoint[];
  forecast: ForecastPoint[];
  advisorForecasts: Array<{ userId: string; forecast: ForecastPoint[] }>;
  seasonality: Array<{ month: string; revenueFactor: number; winsFactor: number; leadsFactor: number; visitsFactor: number; samples: number }>;
  goals: Array<{
    scope: "equipo" | "asesor";
    userId: string | null;
    month: string;
    targetCents: number;
    projectedCents: number;
    projectedPct: number | null;
  }>;
  method: string;
};

export type LeadFeatureRow = {
  leadId: string;
  contactId: string;
  source: string | null;
  channel: string | null;
  createdAt: Date;
  firstResponseMinutes: number | null;
  stageEvents: number;
  hasVisit: boolean;
  hasOffer: boolean;
  amountCents: number | null;
  won: boolean;
  rateBps: number | null;
};

export type ScoredLead = LeadFeatureRow & {
  probability: number;
  factors: Array<{ name: string; contribution: number }>;
  expectedValueCents: number;
};

export type PropertyRecommendation = {
  contactId: string;
  propertyId: string;
  propertyName: string;
  score: number;
  reason: string;
};

export type ModelEvaluation = {
  baselineRate: number | null;
  scoredWinRate: number | null;
  topQuartileWinRate: number | null;
  baselineExpectedValue: number | null;
  scoredExpectedValue: number | null;
  liftPct: number | null;
  sampleSize: number;
  reliable: boolean;
};

export type Phase5Data = {
  scoredLeads: ScoredLead[];
  followUpToday: ScoredLead[];
  recommendations: PropertyRecommendation[];
  evaluation: ModelEvaluation;
  modelVersion: string;
};

export type ExperimentAssignmentRow = {
  experimentId: string;
  experimentName: string;
  metric: string;
  variantId: string;
  label: string;
  isControl: boolean;
  config: Record<string, unknown>;
  entityId: string | null;
  outcome: boolean | null;
  outcomeCents: number | null;
};

export type ExperimentResult = {
  experimentId: string;
  name: string;
  metric: string;
  variants: Array<{
    variantId: string;
    label: string;
    isControl: boolean;
    config: Record<string, unknown>;
    samples: number;
    observed: number;
    conversions: number;
    ratePct: number | null;
    avgOutcomeCents: number | null;
    liftPct: number | null;
  }>;
  reliable: boolean;
  requiredPerVariant: number;
  warning: string | null;
};

export type Phase6Data = { experiments: ExperimentResult[] };

export type QualityIssue = {
  field: string;
  missing: number;
  total: number;
  missingPct: number | null;
  duplicates: number;
};

export type DriftPoint = {
  month: string;
  samples: number;
  accuracyPct: number | null;
  predictedAvgPct: number | null;
  driftPct: number | null;
};

export type ModelVersionRow = {
  id: string;
  name: string;
  version: string;
  status: string;
  trainedAt: string | null;
  metrics: Record<string, unknown>;
};

export type Phase7Data = {
  quality: QualityIssue[];
  drift: DriftPoint[];
  versions: ModelVersionRow[];
  retrainPlan: string;
};

export type RealEstateAnalytics = {
  period: Period;
  window: Window;
  scope: Scope;
  generatedAt: string;
  cards: MetricCard[];
  phase1: Phase1Data;
  phase2: Phase2Data;
  phase3: Phase3Data;
  phase4: Phase4Data;
  phase5: Phase5Data;
  phase6: Phase6Data;
  phase7: Phase7Data;
  limitations: string[];
};
