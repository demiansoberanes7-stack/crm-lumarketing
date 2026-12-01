import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "..", "..");
const home = readFileSync(
  path.join(RAIZ, "src", "components", "dashboard", "dashboard-home.tsx"),
  "utf8"
);

describe("Dashboard sin pestaña de Reportes", () => {
  it("muestra el resumen directamente, sin la pestaña Reportes", () => {
    expect(home).toContain("<DashboardClient");
    expect(home).not.toContain("Reportes");
    expect(home).not.toContain("data-dashboard-tab");
    expect(home).not.toContain("AnalyticsClient");
  });

  it("la ruta /analytics ya no existe", () => {
    expect(existsSync(path.join(RAIZ, "src", "app", "(app)", "analytics"))).toBe(false);
  });
});
