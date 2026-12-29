import { describe, expect, it } from "vitest";
import { buildIngest, nextTry } from "@/server/google/conversions";

const row = { id: "gcv_1", clickId: "abc", clickIdType: "gclid", occurredAt: new Date("2026-12-20T10:00:00Z"), valueCents: 4_500_050, currency: "MXN" };

describe("resultados a Google Ads", () => {
  it("manda solo el clic, la fecha y el monto a la conversión elegida", () => {
    expect(buildIngest(row, "111:222/333")).toEqual({
      destinations: [{ operatingAccount: { accountType: "GOOGLE_ADS", accountId: "222" }, loginAccount: { accountType: "GOOGLE_ADS", accountId: "111" }, productDestinationId: "333" }],
      events: [{ transactionId: "gcv_1", eventTimestamp: "2026-12-20T10:00:00.000Z", eventSource: "WEB", adIdentifiers: { gclid: "abc" }, conversionValue: 45_000.5, currency: "MXN" }],
    });
  });
  it("sin monto no inventa un cero", () => {
    const [event] = buildIngest({ ...row, clickIdType: "wbraid", valueCents: null }, "222/333").events;
    expect(event).not.toHaveProperty("conversionValue");
    expect(event).toMatchObject({ adIdentifiers: { wbraid: "abc" } });
  });
  it("espera más cada vez y se rinde al quinto intento", () => {
    const now = new Date("2026-12-20T10:00:00Z");
    expect([1, 2, 3, 4].map((n) => (nextTry("temporary", n, now)!.getTime() - now.getTime()) / 60_000)).toEqual([15, 60, 240, 720]);
    expect(nextTry("temporary", 5, now)).toBeNull();
    expect(nextTry("not_found", 1, now)).toBeNull();
  });
});
