import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "..", "..");
const home = readFileSync(
  path.join(RAIZ, "src", "components", "dashboard", "dashboard-home.tsx"),
  "utf8"
);

describe("Dashboard con pestañas", () => {
  it("ofrece Resumen y Reportes como secciones estructurales", () => {
    expect(home).toContain('data-dashboard-tab="resumen"');
    expect(home).toContain('data-dashboard-tab="reportes"');
    expect(home).toContain('data-dashboard-panel={tab}');
    expect(home).toContain("AnalyticsClient");
  });

  it("la ruta /analytics ya no existe", () => {
    expect(existsSync(path.join(RAIZ, "src", "app", "(app)", "analytics"))).toBe(false);
  });
});
