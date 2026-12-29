import { describe, expect, it } from "vitest";
import { measurementId } from "@/lib/inventory-landing";
import { readTracking } from "@/lib/landing-tracking";
import { MetaApiError } from "@/lib/meta/client";
import { requestSchema } from "@/lib/lead-questions";
import { parseClickId } from "@/lib/utm";
import { nextAttempt } from "@/server/attribution/conversions";
import { readReferral } from "@/server/attribution/referral";

describe("qué anuncio trajo el mensaje", () => {
  it("WhatsApp, con su número de anuncio y su clic", () => {
    expect(readReferral({ source_id: "120", source_type: "ad", ctwa_clid: "abc", headline: "Casa" })).toEqual({ source_id: "120", source_type: "ad", ctwa_clid: "abc", headline: "Casa" });
  });
  it("Messenger e Instagram, con ad_id", () => {
    expect(readReferral(null, { ad_id: 77, ref: "norte", source: "ADS", ads_context_data: { ad_title: "Departamento" } })).toMatchObject({ source_id: "77", source_type: "ad", ref: "norte", headline: "Departamento" });
  });
  it("un enlace propio o un objeto vacío no son un anuncio", () => {
    expect(readReferral({ ref: "tarjeta" }, {}, "texto", undefined)).toBeUndefined();
  });
});

describe("de dónde llegó la visita", () => {
  it("guarda los UTM, el primer clic y la página", () => {
    expect(readTracking("https://x.mx/inventario/a/casa?utm_source=facebook&utm_campaign=Norte&fbclid=F1")).toEqual({ utm_source: "facebook", utm_campaign: "Norte", click_id: "F1", click_id_type: "fbclid", path: "/inventario/a/casa" });
    expect(readTracking("https://x.mx/inventario/a?pagina=2")).toBeNull();
    expect(parseClickId("https://x.mx/?gclid=G1")).toEqual({ clickId: "G1", clickIdType: "gclid" });
  });
  it("un rastreo dañado no impide pedir atención", () => {
    const shape = requestSchema.shape as Record<string, { safeParse: (value: unknown) => { success: boolean; data?: unknown } }>;
    expect(shape.tracking!.safeParse({ utm_source: 5, otra: "x" }).success).toBe(true);
  });
  it("solo acepta un ID de medición de Analytics", () => {
    expect(measurementId(" g-abc123def4 ")).toBe("G-ABC123DEF4");
    expect(measurementId("UA-1234-1")).toBe("");
  });
});

describe("reintentos hacia Meta", () => {
  const now = new Date("2026-01-10T12:00:00Z");
  it("espera cada vez más y se detiene", () => {
    const waits = [1, 2, 3].map((attempt) => nextAttempt(new MetaApiError("Sin conexión", { status: 0 }), attempt, now, now)!.getTime() - now.getTime());
    expect(waits[0]).toBeGreaterThan(0);
    expect(waits[1]).toBeGreaterThan(waits[0]!);
    expect(waits[2]).toBeGreaterThan(waits[1]!);
    expect(nextAttempt(new MetaApiError("Sin conexión", { status: 0 }), 5, now, new Date("2026-01-15T18:00:00Z"))).toBeNull();
    expect(nextAttempt(new Error("Meta no confirmó"), 1, now, now)).toBeNull();
  });
  it("Meta no acepta hechos de hace más de siete días: ya no se insiste", () => {
    expect(nextAttempt(new MetaApiError("Sin conexión", { status: 0 }), 1, new Date("2026-01-01T12:00:00Z"), now)).toBeNull();
  });
});
