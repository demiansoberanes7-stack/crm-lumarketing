import { describe, expect, it } from "vitest";
import { bandOf, DEFAULT_HEALTH, factorScores, healthAdvice, healthConfigSchema, healthScore, type HealthFacts } from "@/lib/client-health";

const quiet: HealthFacts = { replyMinutes: null, quietDays: 0, activeDays: 1, ageDays: 0, done: 0, missed: 0, clientQuietDays: null };
const score = (facts: Partial<HealthFacts>) => healthScore(factorScores({ ...quiet, ...facts }), DEFAULT_HEALTH);
describe("salud del cliente", () => {
  it("todos tienen calificación, aunque no haya chat ni citas", () => {
    expect(score({})).toBe(100);
    expect(score({ quietDays: 60, activeDays: 1, ageDays: 60 })).toBeLessThan(40);
  });
  it("lo que falta no baja la calificación", () => {
    expect(factorScores(quiet)).toMatchObject({ respuesta: null, seguimientos: null, interes: null });
  });
  it("pondera los cinco factores", () => {
    const scores = factorScores({ replyMinutes: 180, quietDays: 7, activeDays: 3, ageDays: 200, done: 1, missed: 1, clientQuietDays: 90 });
    expect(scores).toEqual({ respuesta: 70, actividad: 100, constancia: 50, seguimientos: 50, interes: 0 });
    expect(healthScore(scores, DEFAULT_HEALTH)).toBe(63);
  });
  it("mientras más esperan una respuesta, menos puntos", () => {
    const values = [5, 45, 200, 600, 1400, 3000, 9000].map((replyMinutes) => factorScores({ ...quiet, replyMinutes }).respuesta!);
    expect(values).toEqual([...values].sort((a, b) => b - a));
    expect(values[0]).toBe(100);
    expect(values.at(-1)).toBe(0);
  });
  it("a quien acaba de llegar no se le pide el contacto de tres meses", () => {
    expect(factorScores({ ...quiet, activeDays: 1, ageDays: 3 }).constancia).toBe(100);
    expect(factorScores({ ...quiet, activeDays: 1, ageDays: 90 }).constancia).toBe(17);
  });
  it("respeta los cortes 80, 60 y 40", () => {
    expect([80, 79, 60, 59, 40, 39].map((value) => bandOf(value, DEFAULT_HEALTH))).toEqual(["saludable", "estable", "estable", "observacion", "observacion", "riesgo"]);
  });
  it("aconseja sobre lo que más puntos quita, y calla si va bien", () => {
    expect(healthAdvice(factorScores({ ...quiet, replyMinutes: 5000, clientQuietDays: 1 }), DEFAULT_HEALTH)).toContain("Contéstale");
    expect(healthAdvice(factorScores(quiet), DEFAULT_HEALTH)).toBeNull();
  });
  it("rechaza pesos que no suman 100, niveles en desorden y los pesos de antes", () => {
    expect(healthConfigSchema.safeParse(DEFAULT_HEALTH).success).toBe(true);
    expect(healthConfigSchema.safeParse({ ...DEFAULT_HEALTH, weights: { ...DEFAULT_HEALTH.weights, respuesta: 30 } }).success).toBe(false);
    expect(healthConfigSchema.safeParse({ ...DEFAULT_HEALTH, stable: 85 }).success).toBe(false);
    expect(healthConfigSchema.safeParse({ ...DEFAULT_HEALTH, weights: { interaccion: 20, compras: 25, seguimientos: 20, satisfaccion: 20, actividad: 15 } }).success).toBe(false);
  });
});
