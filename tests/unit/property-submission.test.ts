import { describe, expect, it } from "vitest";
import { submissionCharacteristics, submissionSchema, submissionTitle } from "@/lib/property-submission";
import { toLandingItem } from "@/lib/inventory-landing";

const valid = {
  requestId: "7b1d3c1e-9a44-4b0e-8f0e-2f6b8e6f0a11", kind: "Casa", operation: "Venta", price: "1200000.50", currency: "MXN",
  city: "Tijuana", neighborhood: "Playas", street: "Calle del Mar 45", bedrooms: "3", bathrooms: "2.5", description: "Amplia",
  name: "Sol Peña", phone: "+52 664 555 0101", email: "", consent: "si",
};
const parse = (change: object = {}) => submissionSchema.safeParse({ ...valid, ...change });
const bad = (change: object) => { const result = parse(change); return result.success ? [] : result.error.issues.map((issue) => issue.path[0]); };

describe("propiedad que manda el público", () => {
  it("acepta lo mínimo y arma el título", () => {
    const result = parse({ neighborhood: undefined, street: undefined, bedrooms: undefined, bathrooms: undefined, description: undefined });
    expect(result.success && submissionTitle(result.data)).toBe("Casa en venta en Tijuana");
  });

  it("rechaza lo que falta o no tiene sentido, campo por campo", () => {
    expect(bad({ price: "" })).toEqual(["price"]);
    expect(bad({ price: "-5" })).toEqual(["price"]);
    expect(bad({ kind: "Castillo" })).toEqual(["kind"]);
    expect(bad({ phone: "123" })).toEqual(["phone"]);
    expect(bad({ phone: "<script>6645550101" })).toEqual(["phone"]);
    expect(bad({ email: "sin-arroba" })).toEqual(["email"]);
    expect(bad({ consent: undefined })).toEqual(["consent"]);
    expect(bad({ bedrooms: "muchas" })).toEqual(["bedrooms"]);
    expect(bad({ description: "x".repeat(1501) })).toEqual(["description"]);
  });

  it("limpia caracteres invisibles e ignora campos que no pidió", () => {
    const result = parse({ city: "Ti\u202ejua\u0000na", estado: "disponible", available: "true", organizationId: "otro" });
    expect(result.success && result.data.city).toBe("Tijuana");
    expect(result.success && Object.keys(result.data)).not.toContain("estado");
  });

  it("acepta el enlace de Google Maps, lo ubica y no lo publica", () => {
    const pin = "https://www.google.com/maps/place/Casa/@32.5,-117.0,17z/data=!3d32.51!4d-117.02";
    const { data } = parse({ mapsUrl: `Casa en Playas ${pin}` }) as { data: Parameters<typeof submissionCharacteristics>[0] };
    const characteristics = submissionCharacteristics(data);
    expect(characteristics).toMatchObject({ _enlaceGoogleMaps: pin, Latitud: "32.51", Longitud: "-117.02" });
    const item = toLandingItem({ id: "p1", tipo: "inmueble", name: "Casa", price: 1, currency: "MXN", estado: "disponible", description: null, shortDescription: null, longDescription: null, caracteristicas: characteristics });
    expect(JSON.stringify(item)).not.toMatch(/google|32\.5|117/);
    expect(parse({ mapsUrl: "" }).success).toBe(true);
    expect(bad({ mapsUrl: "https://mapas.example.test/x" })).toEqual(["mapsUrl"]);
    expect(bad({ mapsUrl: "javascript:alert(1)" })).toEqual(["mapsUrl"]);
  });

  it("ni el nombre, ni el teléfono, ni la calle llegan a la página pública", () => {
    const { data } = parse() as { data: Parameters<typeof submissionCharacteristics>[0] };
    const characteristics = submissionCharacteristics(data);
    expect(JSON.stringify(characteristics)).not.toMatch(/Sol|664/);
    const item = toLandingItem({ id: "p1", tipo: "inmueble", name: submissionTitle(data), price: 1, currency: "MXN", estado: "disponible", description: data.description, shortDescription: null, longDescription: null, caracteristicas: characteristics });
    expect(JSON.stringify(item)).not.toContain("Calle del Mar");
  });
});
