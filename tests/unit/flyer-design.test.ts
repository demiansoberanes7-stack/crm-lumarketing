import { describe, expect, it } from "vitest";
import { DEFAULT_FICHA_DESIGN, normalizeFichaDesign } from "@/lib/business-settings";

describe("flyer tagline design", () => {
  it("defaults legacy business settings to the flyer badge", () => {
    expect(normalizeFichaDesign(undefined).flyerTagline).toBe("ASESORIAS TOTALMENTE GRATIS");
    expect(DEFAULT_FICHA_DESIGN.flyerTagline).toBe("ASESORIAS TOTALMENTE GRATIS");
  });

  it("normalizes a custom tagline", () => {
    expect(normalizeFichaDesign({ flyerTagline: "  Atención personalizada  " }).flyerTagline).toBe("Atención personalizada");
  });
});
