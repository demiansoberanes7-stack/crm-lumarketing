import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  buildFunnel,
  buildResponseSummary,
  buildSourceCloseRates,
  buildWindow,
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
      { leadId: "l1", source: "referido", channel: "whatsapp", won: "won", amountCents: 100000, advisorId: "u_1" },
      { leadId: "l2", source: "referido", channel: "whatsapp", won: "lost", amountCents: null, advisorId: "u_1" },
      { leadId: "l3", source: "anuncio", channel: "instagram", won: "lost", amountCents: null, advisorId: "u_2" },
    ];
    const sources = buildSourceCloseRates(rows);
    expect(sources[0]).toMatchObject({ source: "referido", leads: 2, wins: 1, closeRatePct: 50, revenueCents: 100000 });
    expect(sources[1]).toMatchObject({ source: "anuncio", closeRatePct: 0 });
  });

  it("la primera respuesta se mide desde el primer mensaje entrante y separa sin respuesta", () => {
    const rows: ConversationRow[] = [
      {
        conversationId: "c1", channel: "whatsapp", won: "won", advisorId: "u_1",
        firstInboundAt: new Date("2026-01-01T00:00:00.000Z"),
        firstResponseAt: new Date("2026-01-01T00:30:00.000Z"),
      },
      {
        conversationId: "c2", channel: "instagram", won: "lost", advisorId: "u_1",
        firstInboundAt: new Date("2026-01-02T00:00:00.000Z"),
        firstResponseAt: new Date("2026-01-03T02:00:00.000Z"),
      },
      {
        conversationId: "c3", channel: "messenger", won: "lost", advisorId: "u_1",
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
