import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { mergeScan, solutionFor } from "@/lib/security-report";
import dependencies from "@/server/security/dependencies.json";
import { productionPackages } from "../../scripts/generar-dependencias.mjs";

const vuln = (id: string, severity: "alta" | "baja" = "alta") => ({ id, package: "lib", version: "1.0.0", severity, summary: "x", fixedIn: "1.0.1", url: `https://osv.dev/${id}` });

describe("panel de seguridad", () => {
  it("la lista de librerías coincide con el candado (si falla: pnpm deps:lista)", () => {
    const packages = productionPackages(readFileSync("pnpm-lock.yaml", "utf8"));
    expect(dependencies).toEqual(packages);
    expect(packages.some((entry) => entry.startsWith("next@"))).toBe(true);
    // Lo que solo sirve para revisar el código no llega a producción.
    expect(packages.some((entry) => entry.startsWith("eslint@"))).toBe(false);
  });

  it("conserva la fecha de lo que sigue abierto y marca lo resuelto", () => {
    const first = mergeScan({ scans: [], findings: [] }, [vuln("A"), vuln("B", "baja")], 10, "2026-01-01T00:00:00.000Z");
    expect(first.scans[0]).toMatchObject({ open: 2, added: 2, resolved: 0 });
    const second = mergeScan(first, [vuln("B", "baja")], 10, "2026-01-02T00:00:00.000Z");
    expect(second.scans).toHaveLength(2);
    expect(second.scans[0]).toMatchObject({ open: 1, added: 0, resolved: 1 });
    expect(second.findings.map((item) => [item.id, item.firstSeen.slice(8, 10), item.resolvedAt?.slice(8, 10) ?? null])).toEqual([["B", "01", null], ["A", "01", "02"]]);
    const third = mergeScan(second, [vuln("A")], 10, "2026-01-03T00:00:00.000Z");
    expect(third.findings.find((item) => item.id === "A")?.resolvedAt).toBeNull();
    expect(third.scans[0]).toMatchObject({ open: 1, added: 1, resolved: 1 });
  });

  it("dice a qué versión actualizar, o que aún no la hay", () => {
    const base = { ...vuln("A"), firstSeen: "", resolvedAt: null };
    expect(solutionFor(base)).toContain("1.0.1");
    expect(solutionFor({ ...base, fixedIn: null })).toContain("Aún no hay versión corregida");
  });
});
