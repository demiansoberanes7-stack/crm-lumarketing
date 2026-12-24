import { describe, expect, it } from "vitest";
import { isGoogleMapsUrl, parseGoogleMapsLocationUrl } from "@/lib/google-maps-location";

describe("ubicaciones desde Google Maps", () => {
  it("reconoce enlaces cortos oficiales, sin aceptar dominios parecidos", () => {
    expect(isGoogleMapsUrl("https://maps.app.goo.gl/jFAf4Ya7kqfA3ReH6")).toBe(true);
    expect(isGoogleMapsUrl("https://www.google.com/maps/place/Hospital+del+Prado")).toBe(true);
    expect(isGoogleMapsUrl("https://google.com.evil.example/maps/place/otro")).toBe(false);
    expect(isGoogleMapsUrl("http://maps.app.goo.gl/abc")).toBe(false);
  });

  it("extrae dirección y coordenadas de una URL de Google Maps completa", () => {
    expect(parseGoogleMapsLocationUrl("https://www.google.com/maps/place/Hospital+del+prado/@32.5099979,-116.9927842,17z/data=!3d32.5099979!4d-116.9902093")).toMatchObject({
      query: "Hospital del prado",
      latitude: "32.5099979",
      longitude: "-116.9902093",
    });
  });
});
