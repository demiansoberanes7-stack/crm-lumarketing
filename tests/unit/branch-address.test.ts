import { describe, expect, it } from "vitest";
import { branchMapHref, joinBranchAddress, splitBranchAddress } from "@/lib/branch-address";
import { isDarkCutout } from "@/components/business-logo";

describe("dirección de sucursal con enlace de Google Maps", () => {
  const link = "https://maps.app.goo.gl/AbC123";
  it("separa y vuelve a juntar texto y enlace", () => {
    const address = joinBranchAddress("Av. Revolución 100, Tijuana", link);
    expect(splitBranchAddress(address)).toEqual({ text: "Av. Revolución 100, Tijuana", mapsUrl: link });
    expect(splitBranchAddress(link)).toEqual({ text: "", mapsUrl: link });
    expect(splitBranchAddress(null)).toEqual({ text: "", mapsUrl: null });
  });
  it("solo abre enlaces de Google Maps", () => {
    expect(branchMapHref(`Centro ${link}`)).toBe(link);
    expect(branchMapHref("javascript:alert(1)")).toMatch(/^https:\/\/www\.google\.com\/maps\/search/);
    expect(branchMapHref("https://otro.sitio/maps")).toMatch(/^https:\/\/www\.google\.com\/maps\/search/);
    expect(branchMapHref("")).toBeNull();
  });
});

describe("logo en modo oscuro", () => {
  const pixels = (...list: number[][]) => new Uint8ClampedArray(list.flat());
  const clear = [0, 0, 0, 0], black = [10, 10, 10, 255], gold = [217, 164, 65, 255], white = [255, 255, 255, 255];
  it("solo cambia dibujos oscuros sobre transparente", () => {
    expect(isDarkCutout(pixels(clear, clear, black, gold))).toBe(true);
    expect(isDarkCutout(pixels(clear, clear, white, white))).toBe(false);
    expect(isDarkCutout(pixels(white, white, black, gold))).toBe(false);
  });
});
