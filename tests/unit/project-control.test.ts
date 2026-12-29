import { afterEach, describe, expect, it, vi } from "vitest";
import { clientNoteSchema, closesCycle, controlActionSchema, expensesByConcept, hoursLabel, matchConcept, projectFinance, publicReplySchema, tasksProgress } from "@/lib/project-control";
import { featureOn } from "@/server/features";
import { progressToken, progressTokenMatches } from "@/server/projects/progress";

vi.mock("@/lib/env", () => ({ getEnv: () => ({ BETTER_AUTH_SECRET: "secreto-de-prueba" }) }));
afterEach(() => vi.unstubAllEnvs());

describe("funciones nuevas", () => {
  it("vienen apagadas y se encienden todas o una por una", () => {
    expect(featureOn("proyectos")).toBe(false);
    vi.stubEnv("FUNCIONES_NUEVAS", "salud, Proyectos");
    expect([featureOn("proyectos"), featureOn("reportes")]).toEqual([true, false]);
    vi.stubEnv("FUNCIONES_NUEVAS", "todas");
    expect(featureOn("reportes")).toBe(true);
  });
});

describe("control de proyectos", () => {
  it("impide que dos tareas se esperen en círculo", () => {
    const edges = [{ taskId: "b", dependsOnId: "a" }, { taskId: "c", dependsOnId: "b" }];
    expect(closesCycle(edges, "a", "c")).toBe(true);
    expect(closesCycle(edges, "a", "a")).toBe(true);
    expect(closesCycle(edges, "c", "a")).toBe(false);
  });

  it("el avance cuenta las subtareas de lo que sigue abierto", () => {
    const tasks = [{ id: "a", estado: "terminado" }, { id: "b", estado: "pendiente" }];
    expect(tasksProgress(tasks, [{ taskId: "b", done: true }, { taskId: "b", done: false }])).toBe(75);
    expect(tasksProgress([], [])).toBe(0);
  });

  it("la utilidad resta gastos y horas, y no confunde lo acordado con lo cobrado", () => {
    expect(projectFinance({ agreedCents: 100_000, collectedCents: 30_000, expenseCents: 20_000, minutes: 90, hourlyCostCents: 20_000, budgetCents: 40_000 }))
      .toMatchObject({ laborCents: 30_000, costCents: 50_000, profitCents: 50_000, marginPercent: 50, availableCents: -10_000 });
    expect(projectFinance({ agreedCents: 0, collectedCents: 0, expenseCents: 1, minutes: 0, hourlyCostCents: null, budgetCents: null }).marginPercent).toBeNull();
  });

  it("la ganancia cuenta las horas planeadas que faltan, y sin ingreso no inventa una pérdida", () => {
    // Un minuto trabajado de 3 horas planeadas, a $250.00 la hora y con $2,000.00 de presupuesto.
    const base = { collectedCents: 0, expenseCents: 0, minutes: 1, budgetMinutes: 180, hourlyCostCents: 25_000, budgetCents: 200_000 };
    expect(projectFinance({ ...base, agreedCents: 0 })).toMatchObject({ laborCents: 417, availableCents: 199_583, estimatedLaborCents: 75_000, availableAtEndCents: 125_000, profitCents: null, marginPercent: null });
    expect(projectFinance({ ...base, agreedCents: 300_000 })).toMatchObject({ profitCents: 225_000, marginPercent: 75 });
    // Si ya se trabajó de más, manda lo trabajado.
    expect(projectFinance({ ...base, agreedCents: 300_000, minutes: 240 })).toMatchObject({ estimatedLaborCents: 100_000, profitCents: 200_000 });
  });

  it("un ingreso sin cotización cuenta en la utilidad, sin sumarse a lo acordado", () => {
    const base = { expenseCents: 20_000, minutes: 0, hourlyCostCents: null, budgetCents: null };
    expect(projectFinance({ ...base, agreedCents: 0, collectedCents: 50_000 })).toMatchObject({ balanceCents: 30_000, profitCents: 30_000 });
    expect(projectFinance({ ...base, agreedCents: 100_000, collectedCents: 50_000 })).toMatchObject({ balanceCents: 30_000, profitCents: 80_000 });
  });

  it("junta los egresos por concepto aunque cambien acentos o mayúsculas", () => {
    const rows = [{ kind: "viaticos", amountCents: 100 }, { kind: "Permisos", amountCents: 500 }, { kind: "Viáticos", amountCents: 50 }];
    expect(expensesByConcept(rows).map(({ concept, amountCents }) => [concept, amountCents])).toEqual([["Permisos", 500], ["Viáticos", 150]]);
    expect(matchConcept(" MEMBRESIAS ", [])).toBe("Membresías");
    expect(matchConcept("permisos", ["Permisos"])).toBe("Permisos");
    expect(matchConcept("Renta  de equipo", [])).toBe("Renta de equipo");
  });

  it("acepta un concepto escrito a mano, pero no vacío", () => {
    const expense = { action: "expense.add", description: "Trámite", kind: "Permisos", amountCents: 100 };
    expect(controlActionSchema.safeParse(expense).success).toBe(true);
    expect(controlActionSchema.safeParse({ ...expense, kind: "  " }).success).toBe(false);
  });

  it("un ingreso necesita monto y método conocidos", () => {
    const income = { action: "income.add", description: "Anticipo", method: "Efectivo", amountCents: 100, chargeId: null };
    expect(controlActionSchema.safeParse(income).success).toBe(true);
    expect(controlActionSchema.safeParse({ ...income, amountCents: 0 }).success).toBe(false);
    expect(controlActionSchema.safeParse({ ...income, method: "Bitcoin" }).success).toBe(false);
  });

  it("no acepta enlaces que ejecuten código ni calificaciones fuera de 1 a 5", () => {
    expect(controlActionSchema.safeParse({ action: "delivery.add", title: "Sitio", link: "javascript:alert(1)" }).success).toBe(false);
    const survey = { quality: 5, timing: 5, attention: 5, communication: 5, overall: 6 };
    expect(publicReplySchema.safeParse({ survey }).success).toBe(false);
    expect(hoursLabel(95)).toBe("1 h 35 min");
  });

  it("la liga del avance deja de servir al cambiar de versión o de proyecto", () => {
    const token = progressToken("prj_a", 1);
    expect(progressTokenMatches(token, "prj_a", 1)).toBe(true);
    expect(progressTokenMatches(token, "prj_a", 2)).toBe(false);
    expect(progressTokenMatches(token, "prj_b", 1)).toBe(false);
    expect(progressTokenMatches("prj_a.", "prj_a", 1)).toBe(false);
  });

  it("la nota del cliente necesita nombre y texto, y nada más", () => {
    expect(clientNoteSchema.safeParse({ name: "Clara", body: "¿Cuándo terminan?" }).success).toBe(true);
    expect(clientNoteSchema.safeParse({ name: "Clara", body: "   " }).success).toBe(false);
    expect(clientNoteSchema.safeParse({ name: "Clara", body: "x", projectId: "otro" }).success).toBe(false);
  });
});
