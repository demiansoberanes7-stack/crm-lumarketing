import { describe, expect, it } from "vitest";
import { dashboardCurrencyValue } from "@/components/dashboard/currency-context";

describe("formato de moneda del dashboard", () => {
  it("convierte centavos a pesos igual que Balance General", () => {
    expect(dashboardCurrencyValue(100_000, "MXN", null)).toBe("$1,000.00");
  });

  it("convierte de MXN a USD después de convertir centavos a pesos", () => {
    expect(dashboardCurrencyValue(100_000, "USD", 20)).toMatch(/50\.00$/);
  });
});
