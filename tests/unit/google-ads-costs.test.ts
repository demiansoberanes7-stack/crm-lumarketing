import { describe, expect, it } from "vitest";
import { dailyRows } from "@/server/ads/google-sync";
import { dailyCampaignQuery } from "@/server/google/ads";

describe("costo diario de Google Ads", () => {
  it("convierte millonésimas a centavos y conserva la fracción de conversión", () => {
    const [row] = dailyRows("org", [{ campaign: { id: "7", name: "Preventa" }, customer: { currencyCode: "USD" }, segments: { date: "2026-12-20" }, metrics: { costMicros: "1234560000", clicks: "8", impressions: "90", conversions: 1.4, conversionsValue: 10.5 } }]);
    expect(row).toMatchObject({ platform: "google_ads", campaignExternalId: "7", dateStart: "2026-12-20", dateStop: "2026-12-20", currency: "USD", spendCents: 123_456, clicks: 8, impressions: 90, conversions: 1, conversionValueCents: 1050, raw: { conversions: 1.4 } });
  });
  it("descarta filas sin campaña o sin día", () => {
    expect(dailyRows("org", [{ campaign: { id: "7" } }, { segments: { date: "2026-12-20" } }])).toEqual([]);
  });
  it("pide las cifras separadas por día", () => {
    expect(dailyCampaignQuery("2026-12-01", "2026-12-07")).toMatch(/^SELECT segments\.date, campaign\.id.*BETWEEN '2026-12-01' AND '2026-12-07'$/);
  });
});
