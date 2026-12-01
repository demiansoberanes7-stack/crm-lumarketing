import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "..", "..");
const leer = (...rel: string[]) => readFileSync(path.join(RAIZ, ...rel), "utf8");

describe("Dashboard: colores compartidos y tipos de gráfica", () => {
  it("define una paleta única para las seis series", () => {
    const css = leer("src", "app", "globals.css");
    expect(css).toContain("--chart-1: #173a7a");
    expect(css).toContain("--chart-2: #0f7b4f");
    expect(css).toContain("--chart-3: #e9a23b");
    expect(css).toContain("--chart-4: #7c8cf8");
  });

  it("expone barras, líneas, pastel, columnas, donut y área", () => {
    const charts = leer("src", "components", "dashboard", "charts.tsx");
    for (const nombre of [
      "BarChartCard",
      "LineChartCard",
      "PieChartCard",
      "ColumnChartCard",
      "DonutChartCard",
      "AreaChartCard",
    ]) {
      expect(charts).toContain(`export function ${nombre}`);
    }
  });

  it("muestra los seis tipos en el dashboard", () => {
    const section = leer("src", "components", "dashboard", "chart-types-section.tsx");
    expect(section).toContain("Gráfica de Barras");
    expect(section).toContain("Gráfica de Líneas");
    expect(section).toContain("Gráfica de Pastel");
    expect(section).toContain("Gráfica de Columnas");
    expect(section).toContain("Gráfica de Donut");
    expect(section).toContain("Gráfica de Área");
  });

  it("resalta las cifras importantes con el mismo tono semántico", () => {
    const kpi = leer("src", "components", "dashboard", "kpi-card.tsx");
    const tonos = leer("src", "lib", "chart-colors.ts");
    expect(kpi).toContain("INSIGHT_TONES");
    expect(tonos).toContain("chip: \"border-success-soft bg-success-tint text-success-text\"");
  });
});
