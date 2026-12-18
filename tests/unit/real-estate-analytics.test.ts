import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  analyzeExperiments,
  buildCustomerValues,
  buildDaysOnMarket,
  buildForecast,
  buildFunnel,
  evaluateModel,
  recommendProperties,
  buildOperationProfitability,
  buildPricePerM2,
  buildPriceVsClose,
  buildResponseSummary,
  buildPredictionDrift,
  buildQualityReport,
  buildRentalPortfolio,
  buildRetrainPlan,
  buildSourceCloseRates,
  buildWindow,
  scoreLeads,
  card,
  changePct,
  median,
} from "@/server/real-estate-analytics/compute";
import type { ConversationRow, SourceLeadRow, StageEventRow } from "@/server/real-estate-analytics/types";

function event(leadId: string, stageId: string, position: number, days: number, kind = "open"): StageEventRow {
  return {
    leadId,
    stageId,
    stageName: `Etapa ${position}`,
    stageKind: kind,
    stagePosition: position,
    occurredAt: new Date(Date.UTC(2026, 0, 1 + days)),
    advisorId: "u_1",
  };
}

describe("ventanas y comparación", () => {
  it("construye ventanas equivalentes para el periodo actual y el anterior", () => {
    const window = buildWindow("30d", new Date("2026-02-01T00:00:00.000Z"));
    expect(window.days).toBe(30);
    expect(window.to.getTime() - window.from.getTime()).toBe(30 * 86_400_000);
    expect(window.from.getTime() - window.prevFrom.getTime()).toBe(30 * 86_400_000);
    expect(window.prevTo.getTime()).toBe(window.from.getTime());
  });

  it("denominador cero no inventa comparación", () => {
    expect(changePct(5, 0)).toBeNull();
    expect(changePct(null, 5)).toBeNull();
    expect(changePct(15, 10)).toBe(50);
    expect(median([])).toBeNull();
    expect(median([1, 3])).toBe(2);
  });
});

describe("fase 1 — analítica descriptiva", () => {
  it("el embudo cuenta leads distintos y calcula conversión entre etapas contiguas", () => {
    const funnel = buildFunnel([
      event("l1", "s1", 1, 0),
      event("l2", "s1", 1, 1),
      event("l1", "s2", 2, 4, "qualified"),
    ]);
    expect(funnel[0]).toMatchObject({ leads: 2, conversionFromPreviousPct: null });
    expect(funnel[1]).toMatchObject({ leads: 1, conversionFromPreviousPct: 50 });
    // La permanencia se atribuye a la etapa en la que el lead estuvo (s1).
    expect(funnel[0]?.avgDaysInStage).toBe(4);
    expect(funnel[1]?.avgDaysInStage).toBeNull();
  });

  it("la tasa de cierre por fuente usa solo leads de esa fuente", () => {
    const rows: SourceLeadRow[] = [
      { leadId: "l1", source: "referido", channel: "whatsapp", won: true, amountCents: 100000, advisorId: "u_1" },
      { leadId: "l2", source: "referido", channel: "whatsapp", won: false, amountCents: null, advisorId: "u_1" },
      { leadId: "l3", source: "anuncio", channel: "instagram", won: false, amountCents: null, advisorId: "u_2" },
    ];
    const sources = buildSourceCloseRates(rows);
    expect(sources[0]).toMatchObject({ source: "referido", leads: 2, wins: 1, closeRatePct: 50, revenueCents: 100000 });
    expect(sources[1]).toMatchObject({ source: "anuncio", closeRatePct: 0 });
  });

  it("la primera respuesta se mide desde el primer mensaje entrante y separa sin respuesta", () => {
    const rows: ConversationRow[] = [
      {
        conversationId: "c1", channel: "whatsapp", won: true, advisorId: "u_1",
        firstInboundAt: new Date("2026-01-01T00:00:00.000Z"),
        firstResponseAt: new Date("2026-01-01T00:30:00.000Z"),
      },
      {
        conversationId: "c2", channel: "instagram", won: false, advisorId: "u_1",
        firstInboundAt: new Date("2026-01-02T00:00:00.000Z"),
        firstResponseAt: new Date("2026-01-03T02:00:00.000Z"),
      },
      {
        conversationId: "c3", channel: "messenger", won: false, advisorId: "u_1",
        firstInboundAt: new Date("2026-01-03T00:00:00.000Z"),
        firstResponseAt: null,
      },
    ];
    const response = buildResponseSummary(rows);
    expect(response).toMatchObject({ answered: 2, unanswered: 1, medianMinutes: 795, withinHourPct: 50, wonWithinHour: 1 });
  });

  it("una tarjeta incluye siempre valor, comparación y acción", () => {
    const result = card({
      id: "tasa_cierre", title: "Tasa de cierre", definition: "Ganados ÷ leads",
      decision: "Invertir en volumen o conversión", value: 20, unit: "percent", previous: 10,
      action: "Revisar etapa con peor conversión", available: true, source: "lead", phase: 1,
    });
    expect(result.changePct).toBe(100);
    expect(result.action).toBeTruthy();
  });

  it("el endpoint aplicaBusinessContext y alcance por asesor", () => {
    const source = readFileSync("src/app/api/analytics/real-estate/route.ts", "utf8");
    expect(source).toContain("withBusinessContext");
    expect(source).toContain("authorizationScope");
    expect(source).toContain("admin: readScope.mode === \"all\"");
  });
});

describe("fase 2 — valor del cliente y rentas", () => {
  const now = new Date("2026-06-01T00:00:00.000Z");
  const base = {
    name: "Cliente",
    zoneOfInterest: null,
    budget: null,
    purchases: 0,
    purchaseCents: 0,
    commissionCents: 0,
    rentals: 0,
    mrrCents: 0,
    referrals: 0,
    lastActivityAt: now,
  };

  it("el valor del cliente suma comisión estimada y doce meses de renta", () => {
    const rows = [
      { ...base, contactId: "c1", purchases: 2, purchaseCents: 1_000_000, commissionCents: 40_000, mrrCents: 15_000 },
      { ...base, contactId: "c2", purchases: 1, purchaseCents: 500_000, commissionCents: 20_000 },
    ];
    const values = buildCustomerValues(rows, now);
    expect(values[0]).toMatchObject({
      contactId: "c1",
      lifetimeValueCents: 1_220_000,
      segment: "inversionista_recurrente",
      priority: false,
    });
  });

  it("marca dormido con valor y cliente de alto valor por cuartil", () => {
    const rows = Array.from({ length: 5 }, (_, index) => ({
      ...base,
      contactId: `c${index}`,
      purchaseCents: (index + 1) * 100_000,
      commissionCents: 0,
      lastActivityAt: index === 0 ? new Date("2025-01-01T00:00:00.000Z") : now,
    }));
    const values = buildCustomerValues(rows, now);
    expect(values.find((item) => item.contactId === "c0")).toMatchObject({
      segment: "dormido_potencial",
      priority: true,
    });
    expect(values.some((item) => item.segment === "alto_valor")).toBe(true);
  });

  it("el riesgo de renovación exige vencimiento cercano y pago ausente", () => {
    const portfolio = buildRentalPortfolio([
      {
        contractId: "rc1", contactId: "c1", propertyId: "p1", monthlyRentCents: 15_000,
        endDate: "2026-06-15", status: "vigente",
        lastPaymentAt: new Date("2026-05-01T00:00:00.000Z"),
      },
      {
        contractId: "rc2", contactId: "c2", propertyId: "p2", monthlyRentCents: 20_000,
        endDate: "2026-06-15", status: "vigente",
        lastPaymentAt: null,
      },
    ], now);
    expect(portfolio).toMatchObject({ activeContracts: 2, mrrCents: 35_000, expiringSoon: 2, renewalRisk: 1 });
    expect(portfolio.customers.find((item) => item.contractId === "rc2")?.risk).toBe(true);
  });
});

describe("fase 3 — precios y valor de propiedades", () => {
  const now = new Date("2026-06-01T00:00:00.000Z");
  const offer = (over: Partial<import("@/server/real-estate-analytics/types").ClosedOfferRow> = {}) => ({
    offerId: "of1", propertyId: "p1", propertyName: "Casa", type: "inmueble", zone: "Norte",
    askingCents: 1_000_000, closedCents: 900_000, closedAt: now, rateBps: 400,
    directCostCents: 5_000, ...over,
  });
  const property = (over: Partial<import("@/server/real-estate-analytics/types").PropertyRow> = {}) => ({
    id: "p1", name: "Casa", type: "inmueble", zone: "Norte", surfaceM2: 200,
    operation: "venta", priceCents: 1_000_000, status: "disponible", createdAt: now, ...over,
  });

  it("el descuento usa el precio de cierre y no inventa uno", () => {
    const groups = buildPriceVsClose([
      offer(),
      offer({ offerId: "of2", askingCents: 500_000, closedCents: null }),
      offer({ offerId: "of3", zone: "Sur", askingCents: 800_000, closedCents: 800_000 }),
    ]);
    expect(groups[0]).toMatchObject({ group: "inmueble|Norte", samples: 2, avgClosedCents: 900_000 });
    expect(buildPriceVsClose([offer({ closedCents: null })])[0]?.avgDiscountPct).toBeNull();
  });

  it("la señal de sobreprecio compara contra el promedio de propiedades del mismo tipo y zona", () => {
    const rows = buildDaysOnMarket([
      property({ id: "p1", createdAt: new Date("2025-08-05T00:00:00.000Z") }),
      property({ id: "p2", createdAt: new Date("2026-05-22T00:00:00.000Z") }),
      property({ id: "p4", type: "departamento", createdAt: new Date("2026-06-01T00:00:00.000Z") }),
      property({ id: "p3", zone: "Sur", createdAt: new Date("2026-01-20T00:00:00.000Z") }),
    ], now);
    expect(rows[0]?.overpricedSignal).toBe(true);
    expect(rows.find((row) => row.propertyId === "p1")?.zoneAvgDays).toBe(155);
    expect(rows.find((row) => row.propertyId === "p3")?.zoneAvgDays).toBe(132);
  });

  it("el precio por m² usa la mediana del inventario comparable", () => {
    const rows = buildPricePerM2([
      property({ id: "p1", priceCents: 1_000_000, surfaceM2: 200 }),
      property({ id: "p2", priceCents: 1_200_000, surfaceM2: 200 }),
      property({ id: "p3", priceCents: 1_400_000, surfaceM2: 200 }),
    ]);
    expect(rows[0]).toMatchObject({ zone: "Norte", type: "inmueble", samples: 3, medianPricePerM2: 6000 });
  });

  it("la comisión neta descuenta costos directos", () => {
    expect(buildOperationProfitability([offer()])[0]).toMatchObject({
      revenueCents: 36_000, costCents: 5_000, netCommissionCents: 31_000,
    });
  });
});

describe("fase 4 — pronósticos", () => {
  const history = Array.from({ length: 6 }, (_, index) => ({
    month: `2026-${String(index + 1).padStart(2, "0")}`,
    userId: null,
    leads: (index + 1) * 4,
    visits: index + 1,
    wins: index + 1,
    revenueCents: 100_000 * (index + 1),
  }));

  it("proyecta con rango y no con un número único", () => {
    const result = buildForecast(history, [], new Date("2026-06-15T00:00:00.000Z"));
    expect(result.method).toContain("media_movil_3");
    expect(result.forecast).toHaveLength(3);
    for (const point of result.forecast) {
      expect(point.lowCents).toBeLessThan(point.baseCents);
      expect(point.highCents).toBeGreaterThan(point.baseCents);
      expect(point.baseWins).toBeGreaterThan(0);
      expect(point.baseLeads).toBeGreaterThan(point.baseWins);
      expect(point.baseVisits).toBeGreaterThan(0);
    }
  });

  it("compara la proyección contra la meta y marca sin dato si no hay meta", () => {
    const targets = [
      { userId: null, month: "2026-07", targetCents: 500_000 },
      { userId: "u_1", month: "2026-07", targetCents: 200_000 },
    ];
    const result = buildForecast(history, targets, new Date("2026-06-15T00:00:00.000Z"));
    const team = result.goals.find((goal) => goal.scope === "equipo");
    expect(team).toMatchObject({ month: "2026-07", targetCents: 500_000 });
    expect(team?.projectedPct).not.toBeNull();
    expect(result.forecast.find((point) => point.month === "2026-08")?.targetCents).toBeNull();
  });

  it("sin historia devuelve cero proyectado y sin comparación", () => {
    const result = buildForecast([], [], new Date("2026-06-15T00:00:00.000Z"));
    expect(result.forecast[0]?.baseCents).toBe(0);
    expect(result.forecast[0]?.projectedPct).toBeNull();
  });
});

describe("fase 5 — puntaje y recomendaciones", () => {
  const feature = (over: Partial<import("@/server/real-estate-analytics/types").LeadFeatureRow> = {}) => ({
    leadId: "l1", contactId: "c1", source: "referido", channel: "whatsapp",
    createdAt: new Date("2026-06-01T00:00:00.000Z"), firstResponseMinutes: 20,
    stageEvents: 2, hasVisit: true, hasOffer: false, amountCents: 1_000_000,
    won: false, rateBps: 400, ...over,
  });

  it("el puntaje explica sus factores y el valor esperado", () => {
    const scored = scoreLeads([feature()], new Date("2026-06-05T00:00:00.000Z"));
    expect(scored[0]?.probability).toBeGreaterThan(0);
    expect(scored[0]?.factors.some((factor) => factor.name === "visita_registrada")).toBe(true);
    expect(scored[0]?.expectedValueCents).toBe(Math.round(scored[0]!.probability * 40_000));
  });

  it("una respuesta lenta reduce la probabilidad", () => {
    const now = new Date("2026-06-05T00:00:00.000Z");
    const fast = scoreLeads([feature()], now)[0]!;
    const slow = scoreLeads([feature({ firstResponseMinutes: 2000 })], now)[0]!;
    expect(slow.probability).toBeLessThan(fast.probability);
  });

  it("la evaluación marca muestra insuficiente", () => {
    const result = evaluateModel(scoreLeads([feature(), feature({ leadId: "l2" })], new Date("2026-06-05T00:00:00.000Z")), 0.2);
    expect(result.reliable).toBe(false);
    expect(result.sampleSize).toBe(2);
  });

  it("las recomendaciones explican la razón y limitan el número", () => {
    const client = {
      contactId: "c1", name: "Cliente", zoneOfInterest: "Norte", budget: "1,000,000", purchases: 1, purchaseCents: 1_000_000,
      commissionCents: 0, rentals: 0, mrrCents: 0, referrals: 0, lastActivityAt: null,
    };
    const properties = Array.from({ length: 5 }, (_, index) => ({
      id: `p${index}`, name: `Propiedad ${index}`, type: "inmueble", zone: "Norte",
      surfaceM2: 100, operation: "venta", priceCents: 900_000, status: "disponible",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
    }));
    const recommendations = recommendProperties([client], properties);
    expect(recommendations).toHaveLength(3);
    expect(recommendations[0]?.reason).toContain("precio acorde");
  });
});

describe("fase 6 — experimentación", () => {
  const assignment = (over: Partial<import("@/server/real-estate-analytics/types").ExperimentAssignmentRow> = {}) => ({
    experimentId: "e1", experimentName: "Mensaje WhatsApp", metric: "respuesta",
    variantId: "v1", label: "Control", isControl: true, config: { type: "mensaje_whatsapp" }, entityId: "l1",
    outcome: false, outcomeCents: 0, ...over,
  });

  it("avisa cuando la muestra es demasiado pequeña", () => {
    const result = analyzeExperiments([assignment(), assignment({ variantId: "v2", label: "Nuevo", isControl: false })]);
    expect(result[0]?.reliable).toBe(false);
    expect(result[0]?.warning).toContain("Muestra insuficiente");
  });

  it("calcula lift contra control solo cuando hay muestra suficiente", () => {
    const rows = Array.from({ length: 100 }, (_, index) => [
      assignment({ entityId: `c${index}` }),
      assignment({ entityId: `t${index}`, variantId: "v2", label: "Nuevo", isControl: false, outcome: index < 40 }),
    ]).flat();
    const result = analyzeExperiments(rows);
    expect(result[0]?.reliable).toBe(true);
    expect(result[0]?.variants.find((variant) => variant.label === "Nuevo")?.liftPct).toBeNull();
    const withControlWins = rows.map((row) => row.isControl ? { ...row, outcome: row.entityId === "c1" } : row);
    expect(analyzeExperiments(withControlWins)[0]?.variants.find((variant) => variant.label === "Nuevo")?.liftPct).toBe(3900);
  });
});

describe("fase 7 — operación de modelos", () => {
  it("reporta vacíos y no inventa porcentajes sin total", () => {
    const report = buildQualityReport([
      { field: "contact.source", missing: 5, total: 10 },
      { field: "catalog_product.zone", missing: 0, total: 0 },
    ]);
    expect(report[0]?.missingPct).toBe(50);
    expect(report[1]?.missingPct).toBeNull();
  });

  it("detecta deriva mensual entre acierto y probabilidad predicha", () => {
    const drift = buildPredictionDrift([
      { predictedAt: new Date("2026-05-01T00:00:00.000Z"), predictedProbability: 0.7, outcome: false },
      { predictedAt: new Date("2026-05-02T00:00:00.000Z"), predictedProbability: 0.7, outcome: true },
      { predictedAt: new Date("2026-06-01T00:00:00.000Z"), predictedProbability: 0.5, outcome: true },
      { predictedAt: new Date("2026-07-01T00:00:00.000Z"), predictedProbability: 0.6, outcome: true },
    ]);
    expect(drift[0]).toMatchObject({ month: "2026-05", samples: 2, accuracyPct: 50, predictedAvgPct: 70, driftPct: -20 });
    expect(buildRetrainPlan(drift, 1)).toContain("Desviación alta");
  });

  it("sin predicciones no recomienda reentrenar", () => {
    expect(buildRetrainPlan([], 0)).toContain("Sin predicciones registradas");
  });
});
