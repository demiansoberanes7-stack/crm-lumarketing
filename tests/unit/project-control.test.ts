import { afterEach, describe, expect, it, vi } from "vitest";
import { closesCycle, controlActionSchema, hoursLabel, projectFinance, publicReplySchema, tasksProgress } from "@/lib/project-control";
import { featureOn } from "@/server/features";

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

  it("no acepta enlaces que ejecuten código ni calificaciones fuera de 1 a 5", () => {
    expect(controlActionSchema.safeParse({ action: "delivery.add", title: "Sitio", link: "javascript:alert(1)" }).success).toBe(false);
    const survey = { quality: 5, timing: 5, attention: 5, communication: 5, overall: 6 };
    expect(publicReplySchema.safeParse({ survey }).success).toBe(false);
    expect(hoursLabel(95)).toBe("1 h 35 min");
  });
});
