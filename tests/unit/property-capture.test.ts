import { describe, expect, it } from "vitest";
import { bathroomsInput, withCombinedBathrooms } from "@/lib/catalog/bathrooms";
import { ALL_CREDITS, financingLabel, isFinancingSelected, toggleFinancing } from "@/lib/catalog/financing";
import { googleMapsRouteUrl, parseGoogleMapsLocationUrl } from "@/lib/google-maps-location";

describe("baños en un solo campo", () => {
  it("acepta 1.5 y 1,5", () => {
    expect(bathroomsInput("1.5")).toBe("1.5");
    expect(bathroomsInput("1,5")).toBe("1.5");
    expect(bathroomsInput("1.")).toBe("1.");
    expect(bathroomsInput(".5")).toBe("0.5");
    expect(bathroomsInput("1 baño")).toBe("1");
  });
  it("une las fichas que traen medios baños aparte", () => {
    expect(withCombinedBathrooms({ Recámaras: "2", Baños: "1", "Medios baños": "1", Autos: "2" })).toEqual({ Recámaras: "2", Baños: "1.5", Autos: "2" });
    expect(withCombinedBathrooms({ "Medio baño": "1" })).toEqual({ Baños: "0.5" });
    expect(withCombinedBathrooms({ Baños: "2.5", "Medios baños": "0" })).toEqual({ Baños: "2.5" });
    expect(withCombinedBathrooms(null)).toBeNull();
  });
});

describe("varios tipos de financiamiento", () => {
  it("palomea más de uno y respeta el orden de la lista", () => {
    const value = toggleFinancing(toggleFinancing("Bancario", "Infonavit"), "Contado");
    expect(value).toBe("Infonavit, Bancario, Contado");
    expect(toggleFinancing(value, "Infonavit")).toBe("Bancario, Contado");
  });
  it("«Todos los créditos» cubre cada crédito y se puede quitar uno", () => {
    const all = toggleFinancing("Infonavit, Contado", ALL_CREDITS);
    expect(all).toBe("Todos los créditos, Contado");
    expect(isFinancingSelected(all, "Fovissste")).toBe(true);
    expect(toggleFinancing(all, "Fovissste")).toBe("Infonavit, Bancario, Contado");
    expect(toggleFinancing("Infonavit, Bancario", "Fovissste")).toBe(ALL_CREDITS);
  });
  it("conserva un tipo escrito fuera de la lista", () => {
    expect(toggleFinancing("Crédito del vendedor", "Infonavit")).toBe("Infonavit, Crédito del vendedor");
  });
  it("lo anuncia en el volante", () => {
    expect(financingLabel("Infonavit, Bancario, Contado")).toBe("Acepta Infonavit, Bancario y pago de contado");
    expect(financingLabel("Contado")).toBe("Pago de contado");
    expect(financingLabel("Infonavit")).toBe("Acepta Infonavit");
  });
});

describe("ruta en Google Maps", () => {
  const dir = (destination: string) => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}&travelmode=driving`;
  it("va al punto exacto, sin origen para que salga de donde está el asesor", () => {
    expect(googleMapsRouteUrl({ latitude: "32.5", longitude: "-116.9", address: "Tijuana" })).toBe(dir("32.5,-116.9"));
  });
  it("sin coordenadas usa las del enlace, luego la dirección y al final el enlace", () => {
    expect(googleMapsRouteUrl({ mapsUrl: "https://www.google.com/maps/@32.5,-116.9,17z", address: "Tijuana" })).toBe(dir("32.5,-116.9"));
    expect(googleMapsRouteUrl({ mapsUrl: "https://maps.app.goo.gl/abc", address: "Calle 1, Tijuana" })).toBe(dir("Calle 1, Tijuana"));
    expect(googleMapsRouteUrl({ mapsUrl: "https://maps.app.goo.gl/abc" })).toBe("https://maps.app.goo.gl/abc");
    expect(googleMapsRouteUrl({ latitude: "", longitude: "" })).toBeNull();
  });
  it("lee el pin suelto que comparte el celular", () => {
    expect(parseGoogleMapsLocationUrl("https://www.google.com/maps/search/32.501,+-116.956?entry=tts")).toMatchObject({ latitude: "32.501", longitude: "-116.956" });
  });
});
