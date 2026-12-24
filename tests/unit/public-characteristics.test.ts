import { describe, expect, it } from "vitest";
import { DEFAULT_FICHA_DESIGN } from "@/lib/business-settings";
import { publicCharacteristics } from "@/lib/catalog/public-characteristics";

describe("publicCharacteristics", () => {
  it("deja fuera las coordenadas aunque la ubicación sea visible", () => {
    expect(publicCharacteristics(
      { Colonia: "La Presa", Latitud: "32.5014766", Longitud: "-116.8568329", Niveles: "2" },
      { ...DEFAULT_FICHA_DESIGN, showLocation: true }
    )).toEqual({ Colonia: "La Presa", Niveles: "2" });
  });
});
