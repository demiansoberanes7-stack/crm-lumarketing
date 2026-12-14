import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(import.meta.dirname, "../..");
const read = (path: string) => readFileSync(resolve(root, path), "utf8");

describe("Metas financieras", () => {
  it("limita la lectura y creación al permiso financiero del tenant", () => {
    const route = read("src/app/api/finances/goals/route.ts");
    expect(route).toContain('withPermission("finances:access"');
    expect(route).toContain("scoped(schema.financialGoal.organizationId, session.organizationId)");
    expect(route).toContain("body.data.currentAmount > body.data.targetAmount");
  });

  it("limita cambios y borrado a la meta de la organización actual", () => {
    const route = read("src/app/api/finances/goals/[id]/route.ts");
    expect(route).toContain('withPermission("finances:access"');
    expect(route).toContain("scoped(schema.financialGoal.organizationId, session.organizationId");
    expect(route).toContain("currentAmount");
    expect(route).toContain("nextTarget");
    expect(route).toContain('apiError(404, "goal_not_found"');
  });

  it("registra progreso no negativo que no rebasa el objetivo", () => {
    const schema = read("src/lib/db/schema.ts");
    const migration = read("drizzle/0124_financial_goals.sql");
    expect(schema).toContain('check("financial_goal_progress_nonnegative"');
    expect(schema).toContain('check("financial_goal_progress_within_target"');
    expect(migration).toContain('"financial_goal_progress_nonnegative" CHECK ("current_amount" >= 0)');
    expect(migration).toContain('"financial_goal_progress_within_target" CHECK ("current_amount" <= "target_amount")');
  });

  it("conecta la gestión con el Balance y la limpieza de datos", () => {
    const ui = read("src/components/finance/balance-client.tsx");
    const cleanup = read("src/server/data-cleanup.ts");
    expect(ui).toContain("/api/finances/goals");
    expect(ui).toContain("Meta mensual");
    expect(ui).toContain("financial-goals-management");
    expect(ui).not.toContain("Guardar avance");
    expect(ui).not.toContain("Eliminar meta");
    expect(cleanup).toContain("financialGoals: { table: schema.financialGoal");
  });
});
