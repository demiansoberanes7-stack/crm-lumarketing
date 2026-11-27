import { describe, expect, it } from "vitest";
import { createPropertySchema, patchPropertySchema } from "@/server/propiedades/schema";

const validCreate = {
  property: {
    code: "LUM-001",
    type: "casa",
    address: "Av. Revolución 100",
    city: "Tijuana",
    neighborhood: "Zona Centro",
    areaM2: 125.5,
    bedrooms: 3,
    bathrooms: 2.5,
    parking: 2,
    coordinates: { lat: 32.5149, lng: -117.0382 },
  },
  listing: { operation: "venta", priceCents: 45_050_000, currency: "MXN" },
};

describe("schema de alta inmobiliaria", () => {
  it("valida datos físicos y precio entero en centavos", () => {
    expect(createPropertySchema.parse(validCreate)).toEqual(validCreate);
  });

  it("acepta publicar el mismo inmueble en venta o renta como ofertas separadas", () => {
    expect(
      createPropertySchema.safeParse({
        ...validCreate,
        listing: { operation: "renta", priceCents: 2_500_000, currency: "MXN" },
      }).success
    ).toBe(true);
  });

  it("rechaza precio fraccionario, desbordado o moneda no admitida", () => {
    expect(
      createPropertySchema.safeParse({
        ...validCreate,
        listing: { ...validCreate.listing, priceCents: 1.25 },
      }).success
    ).toBe(false);
    expect(
      createPropertySchema.safeParse({
        ...validCreate,
        listing: { ...validCreate.listing, priceCents: Number.MAX_SAFE_INTEGER + 1 },
      }).success
    ).toBe(false);
    expect(
      createPropertySchema.safeParse({
        ...validCreate,
        listing: { ...validCreate.listing, currency: "EUR" },
      }).success
    ).toBe(false);
  });

  it("rechaza datos de asignación/estado que la UI no puede decidir", () => {
    expect(
      createPropertySchema.safeParse({
        ...validCreate,
        listing: { ...validCreate.listing, status: "activa" },
      }).success
    ).toBe(false);
    expect(
      createPropertySchema.safeParse({
        ...validCreate,
        property: { ...validCreate.property, organizationId: "org_ajena" },
      }).success
    ).toBe(false);
  });

  it("valida una edición parcial no vacía", () => {
    expect(patchPropertySchema.parse({ property: { bedrooms: 4 } })).toEqual({
      property: { bedrooms: 4 },
    });
    expect(patchPropertySchema.safeParse({ property: {} }).success).toBe(false);
    expect(
      patchPropertySchema.safeParse({ property: { latitude: 0, longitude: 0 } }).success
    ).toBe(false);
  });
});
