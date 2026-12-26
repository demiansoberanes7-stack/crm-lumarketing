import { describe, expect, it } from "vitest";
import { bandOf, DEFAULT_HEALTH, factorScores, healthAdvice, healthConfigSchema, healthScore } from "@/lib/client-health";

const none = { contactDays: null, purchaseDays: null, done: 0, missed: 0, satisfaction: null, quietDays: null };
describe("salud del cliente", () => {
  it("sin datos no inventa una calificación", () => {
    expect(healthScore(factorScores(none), DEFAULT_HEALTH)).toBeNull();
    expect(healthScore(factorScores({ ...none, satisfaction: 5 }), DEFAULT_HEALTH)).toBeNull();
  });
  it("lo que falta no baja la calificación", () => {
    expect(healthScore(factorScores({ ...none, contactDays: 12, quietDays: 1 }), DEFAULT_HEALTH)).toBe(100);
  });
  it("pondera los cinco factores", () => {
    const scores = factorScores({ contactDays: 6, purchaseDays: 100, done: 1, missed: 1, satisfaction: 3, quietDays: 5 });
    expect(scores).toEqual({ interaccion: 50, compras: 75, seguimientos: 50, satisfaccion: 50, actividad: 100 });
    expect(healthScore(scores, DEFAULT_HEALTH)).toBe(64);
  });
  it("respeta los cortes 80, 60 y 40", () => {
    expect([80, 79, 60, 59, 40, 39].map((value) => bandOf(value, DEFAULT_HEALTH))).toEqual(["saludable", "estable", "estable", "observacion", "observacion", "riesgo"]);
  });
  it("aconseja sobre lo que más puntos quita, y calla si va bien", () => {
    expect(healthAdvice(factorScores({ contactDays: 12, purchaseDays: 700, done: 1, missed: 0, satisfaction: 5, quietDays: 1 }), DEFAULT_HEALTH)).toContain("última compra");
    expect(healthAdvice(factorScores({ ...none, contactDays: 12, quietDays: 1 }), DEFAULT_HEALTH)).toBeNull();
  });
  it("rechaza pesos que no suman 100 y niveles en desorden", () => {
    expect(healthConfigSchema.safeParse(DEFAULT_HEALTH).success).toBe(true);
    expect(healthConfigSchema.safeParse({ ...DEFAULT_HEALTH, weights: { ...DEFAULT_HEALTH.weights, compras: 30 } }).success).toBe(false);
    expect(healthConfigSchema.safeParse({ ...DEFAULT_HEALTH, stable: 85 }).success).toBe(false);
  });
});
