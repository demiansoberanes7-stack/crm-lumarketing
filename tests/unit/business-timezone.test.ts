import { describe, expect, it } from "vitest";
import { DEFAULT_BUSINESS_SETTINGS, normalizeBusinessSettings } from "@/lib/business-settings";

describe("zona horaria de la empresa", () => {
  it("usa Tijuana por defecto y conserva una zona IANA configurable", () => {
    expect(DEFAULT_BUSINESS_SETTINGS.timezone).toBe("America/Tijuana");
    expect(normalizeBusinessSettings({ timezone: "America/Mexico_City" }).timezone)
      .toBe("America/Mexico_City");
  });

  it("descarta zonas no válidas y retorna al default", () => {
    expect(normalizeBusinessSettings({ timezone: "zona-inventada" }).timezone)
      .toBe("America/Tijuana");
  });
});

describe("tasa de referencia USD/MXN", () => {
  it("no inventa una tasa por defecto y conserva una tasa manual positiva", () => {
    expect(DEFAULT_BUSINESS_SETTINGS.usdMxnRate).toBeNull();
    expect(normalizeBusinessSettings({ usdMxnRate: 17.25 }).usdMxnRate).toBe(17.25);
  });

  it("rechaza tasas no positivas o fuera del límite", () => {
    expect(normalizeBusinessSettings({ usdMxnRate: 0 }).usdMxnRate).toBeNull();
    expect(normalizeBusinessSettings({ usdMxnRate: 100001 }).usdMxnRate).toBeNull();
  });
});
