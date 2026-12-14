import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "..", "..");
const modulo = readFileSync(
  path.join(RAIZ, "src", "components", "finance", "rentas-y-balance-client.tsx"),
  "utf8"
);
const nav = readFileSync(path.join(RAIZ, "src", "config", "nav.ts"), "utf8");

describe("Rentas y Balance", () => {
  it("ofrece Balance primero, luego Crédito y Resumen", () => {
    expect(modulo).toContain('id: "balance", label: "Balance"');
    expect(modulo).toContain('id: "rentas", label: "Crédito"');
    expect(modulo).toContain('id: "debts", label: "Deudas"');
    expect(modulo).toContain('id: "resumen", label: "Resumen"');
    expect(modulo.indexOf('id: "balance"')).toBeLessThan(modulo.indexOf('id: "rentas"'));
    expect(modulo).toContain('useState<Tab>("balance")');
    expect(modulo).toContain("data-rentas-tab={item.id}");
    expect(modulo).toContain("data-rentas-panel={tab}");
  });

  it("la única entrada del menú agrupa ambos módulos", () => {
    expect(nav).toContain('label: "Crédito y Balance"');
    expect(nav).not.toContain('label: "Rentas y Balance"');
  });

  it("la migración conecta rentas con la cobranza", () => {
    expect(existsSync(path.join(RAIZ, "drizzle", "0094_rentas_balance.sql"))).toBe(true);
    const sql = readFileSync(path.join(RAIZ, "drizzle", "0094_rentas_balance.sql"), "utf8");
    expect(sql).toContain('"rental_contract_id"');
    expect(sql).toContain('"charge"');
  });
});
