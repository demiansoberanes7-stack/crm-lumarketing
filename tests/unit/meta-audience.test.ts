import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { requestSchema } from "@/lib/lead-questions";
import { audienceChanges, audienceKey, type AudienceKey } from "@/lib/meta-audience";

const sha = (value: string) => createHash("sha256").update(value).digest("hex");

describe("públicos de Meta", () => {
  it("normaliza y cifra teléfono y correo", () => {
    expect(audienceKey("664 123 4567", " Ana@Correo.MX ")).toEqual([sha("526641234567"), sha("ana@correo.mx")]);
    expect(audienceKey("+52 664 123 4567", null)).toEqual([sha("526641234567"), ""]);
  });

  it("sin teléfono ni correo válidos no manda nada", () => {
    expect(audienceKey("123", "sin arroba")).toBeNull();
    expect(audienceKey(null, undefined)).toBeNull();
  });

  it("solo manda lo nuevo y retira a quien ya no debe estar", () => {
    const [a, b, c]: AudienceKey[] = [["a", ""], ["b", ""], ["c", ""]];
    expect(audienceChanges([a!, b!], [b!, c!, c!])).toEqual({ add: [c], remove: [a] });
    expect(audienceChanges([a!], [a!])).toEqual({ add: [], remove: [] });
  });

  it("el permiso para anuncios nunca se da por hecho", () => {
    const base = { requestId: crypto.randomUUID(), name: "Ana", phone: "6641234567", consent: true };
    expect(requestSchema.parse(base).adsConsent).toBe(false);
    expect(requestSchema.parse({ ...base, adsConsent: true }).adsConsent).toBe(true);
  });
});
