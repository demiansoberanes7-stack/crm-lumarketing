import { describe, it, expect } from "vitest";
import {
  safeDivide,
  safePercent,
  conversionRate,
  winRate,
  averageTicket,
  percentChange,
  sumByCurrency,
  formatCurrency,
  formatPercent,
} from "@/server/metrics/compute";
import { METRIC_CATALOG, getMetric, metricsByCategory } from "@/server/metrics/catalog";

describe("metrics: división segura (no disponible ≠ 0)", () => {
  it("devuelve null cuando el denominador es 0 o negativo, no Infinity ni NaN", () => {
    expect(safeDivide(10, 0)).toBeNull();
    expect(safeDivide(10, -1)).toBeNull();
    expect(safeDivide(0, 0)).toBeNull();
    expect(safeDivide(10, null)).toBeNull();
    expect(safeDivide(null, 5)).toBeNull();
    expect(safeDivide(Number.NaN, 5)).toBeNull();
  });
  it("devuelve la razón cuando el denominador es positivo", () => {
    expect(safeDivide(10, 4)).toBe(2.5);
    expect(safePercent(1, 4)).toBe(25);
  });
});

describe("metrics: embudo y cierre", () => {
  it("tasa de conversión = convertidos ÷ oportunidades × 100", () => {
    expect(conversionRate(5, 20)).toBe(25);
    expect(conversionRate(5, 0)).toBeNull();
  });
  it("tasa de cierre = ganados ÷ (ganados + perdidos) × 100", () => {
    expect(winRate(3, 7)).toBe(30);
    expect(winRate(0, 0)).toBeNull();
    expect(winRate(5, 0)).toBe(100);
  });
  it("ticket promedio = ingresos ÷ cobros (null sin cobros)", () => {
    expect(averageTicket(100000, 4)).toBe(25000);
    expect(averageTicket(100000, 0)).toBeNull();
  });
});

describe("metrics: variación entre periodos", () => {
  it("variación porcentual con base 0 es null (no 'creció ∞%')", () => {
    expect(percentChange(150, 100)).toBe(50);
    expect(percentChange(50, 100)).toBe(-50);
    expect(percentChange(10, 0)).toBeNull();
    expect(percentChange(0, 0)).toBeNull();
  });
});

describe("metrics: monedas no se mezclan", () => {
  it("agrupa por moneda y marca `mixed` si hay más de una", () => {
    const { totals, mixed } = sumByCurrency([
      { amount: 100, currency: "MXN" },
      { amount: 50, currency: "mxn" },
      { amount: 20, currency: "USD" },
    ]);
    expect(totals.MXN).toBe(150);
    expect(totals.USD).toBe(20);
    expect(mixed).toBe(true);
  });
  it("una sola moneda no está mezclada y asume MXN por defecto", () => {
    const { totals, mixed } = sumByCurrency([{ amount: 10 }, { amount: 5, currency: null }]);
    expect(totals.MXN).toBe(15);
    expect(mixed).toBe(false);
  });
});

describe("metrics: formateadores", () => {
  it("formatea moneda MXN desde centavos, porcentaje y razón", () => {
    expect(formatCurrency(123450)).toContain("1,234.50");
    expect(formatPercent(42.35)).toBe("42.4%");
  });
});

describe("metrics: catálogo", () => {
  it("cada métrica del catálogo es única y tiene fórmula y fuentes", () => {
    const ids = METRIC_CATALOG.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const m of METRIC_CATALOG) {
      expect(m.formula.length).toBeGreaterThan(0);
      expect(m.requires.length).toBeGreaterThan(0);
    }
  });
  it("getMetric y metricsByCategory filtran correctamente", () => {
    expect(getMetric("new_leads")?.unit).toBe("count");
    expect(getMetric("no_existe")).toBeUndefined();
    const ventas = metricsByCategory("ventas");
    expect(ventas.every((m) => m.category === "ventas")).toBe(true);
    expect(ventas.length).toBeGreaterThan(0);
  });
});
