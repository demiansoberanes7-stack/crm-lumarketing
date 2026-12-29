import { describe, expect, it } from "vitest";
import { advisorRulesSchema, advisorScore, chooseAdvisor, EMPTY_METRICS, openMinutes, profileMatches, readDistribution, rulePriority, type AdvisorMetrics, type AdvisorRules, type Candidate } from "@/lib/lead-distribution";

const base = readDistribution(undefined);
const person = (userId: string, metrics: Partial<AdvisorMetrics> = {}, rules: Partial<AdvisorRules> = {}): Candidate => ({
  userId, metrics: { ...EMPTY_METRICS, ...metrics }, rules: advisorRulesSchema.parse({ participates: true, ...rules }),
});

describe("configuración del reparto", () => {
  it("nace apagada y con nada público", () => {
    expect(base).toMatchObject({ enabled: false, mode: "equitativo", reassign: { enabled: false }, priority: { enabled: false }, page: { enabled: false } });
    expect(base.advisors).toEqual({});
  });
  it("una configuración dañada se comporta como apagada y una incompleta conserva lo suyo", () => {
    expect(readDistribution({ enabled: true, mode: "otro" }).enabled).toBe(false);
    expect(readDistribution({ enabled: true, origins: { chats: true } })).toMatchObject({ enabled: true, origins: { formularios: true, chats: true } });
    expect(readDistribution({ enabled: true, schedule: { start: "19:00", end: "09:00" } }).enabled).toBe(false);
  });
});

describe("a quién le toca", () => {
  it("por turnos, a quien lleva más tiempo sin recibir; quien nunca ha recibido va primero", () => {
    const people = [person("a", { lastAssignedAt: "2026-12-02T00:00:00Z" }), person("b", { lastAssignedAt: "2026-12-01T00:00:00Z" })];
    expect(chooseAdvisor(base, people)).toBe("b");
    expect(chooseAdvisor(base, [...people, person("c")])).toBe("c");
  });
  it("respeta participación, disponibilidad y tope", () => {
    expect(chooseAdvisor(base, [
      person("fuera", {}, { participates: false }), person("vacaciones", {}, { available: false }), person("lleno", { active: 5 }, { capacity: 5 }),
    ])).toBeNull();
    expect(chooseAdvisor(base, [person("lleno", { active: 5 }, { capacity: 5 }), person("libre", { active: 4 }, { capacity: 5 })])).toBe("libre");
  });
  it("prefiere a quien atiende la zona o el tipo, y si nadie coincide participan todos", () => {
    const people = [person("a"), person("b", { lastAssignedAt: "2026-12-02T00:00:00Z" }, { zones: ["Playas de Tijuana"], specialties: ["Terreno"] })];
    expect(chooseAdvisor(base, people, { zone: "playas de tijuana, sección costa" })).toBe("b");
    expect(chooseAdvisor(base, people, { traits: ["terreno"] })).toBe("b");
    expect(chooseAdvisor(base, people, { zone: "Rosarito" })).toBe("a");
    expect(chooseAdvisor({ ...base, matchProfile: false }, people, { traits: ["Terreno"] })).toBe("a");
    expect(profileMatches(people[1]!.rules, { zone: "Playas de Tijuana", traits: ["Terreno", null] })).toBe(2);
  });
  it("por desempeño, los pesos deciden", () => {
    const config = { ...base, mode: "rendimiento" as const };
    const only = (measure: string) => ({ ...config, weights: Object.fromEntries(Object.keys(base.weights).map((key) => [key, key === measure ? 100 : 0])) as typeof base.weights });
    const people = [person("cerrador", { active: 20, conversionPct: 60, won: 9 }), person("libre", { active: 2, conversionPct: 5, won: 1 })];
    expect(chooseAdvisor(only("conversion"), people)).toBe("cerrador");
    expect(chooseAdvisor(only("carga"), people)).toBe("libre");
  });
  it("quien no tiene datos no queda castigado ni premiado", () => {
    const fresh = person("nuevo");
    expect(advisorScore(fresh, [fresh], { ...base.weights, carga: 0 })).toBe(50);
    expect(advisorScore(fresh, [fresh], Object.fromEntries(Object.keys(base.weights).map((key) => [key, 0])) as typeof base.weights)).toBe(0);
  });
  it("al reasignar no vuelve a quien ya lo tuvo", () => {
    expect(chooseAdvisor(base, [person("a"), person("b")], {}, ["a"])).toBe("b");
    expect(chooseAdvisor(base, [person("a")], {}, ["a"])).toBeNull();
  });
});

describe("minutos con el negocio abierto", () => {
  const zone = "America/Tijuana";
  it("no cuenta la noche ni el domingo", () => {
    // Sábado 26 a las 18:30 → lunes 28 a las 9:30, hora de Tijuana (UTC-8).
    expect(openMinutes(new Date("2026-12-27T02:30:00Z"), new Date("2026-12-28T17:30:00Z"), base.schedule, zone)).toBe(60);
    expect(openMinutes(new Date("2026-12-27T18:00:00Z"), new Date("2026-12-27T20:00:00Z"), base.schedule, zone)).toBe(0);
  });
});

describe("prioridad por regla", () => {
  const on = { ...base.priority, enabled: true };
  it("apagada, sin plazo o con un texto libre no decide nada", () => {
    expect(rulePriority(base.priority, "Este mes", undefined)).toBeNull();
    expect(rulePriority(on, undefined, undefined)).toBeNull();
    expect(rulePriority(on, "pronto", undefined)).toBeNull();
  });
  it("sigue la regla y puede exigir forma de pago para «Alta»", () => {
    expect(rulePriority(on, "Este mes", undefined)).toBe("alta");
    expect(rulePriority({ ...on, needsPayment: true }, "Este mes", "Aún no lo sé")).toBe("media");
    expect(rulePriority({ ...on, needsPayment: true }, "Este mes", "De contado")).toBe("alta");
    expect(rulePriority({ ...on, byTimeline: { ...on.byTimeline, "Este mes": "" } }, "Este mes", undefined)).toBeNull();
  });
});
