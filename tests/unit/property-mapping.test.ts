import { describe, expect, it } from "vitest";
import {
  apiPropertyToFrontend,
  formatMoney,
  parseMoneyToCents,
  primaryListing,
  propertyCreatePayload,
  propertyPatchPayload,
  type ApiProperty,
} from "@/lib/crm/property-mapping";
import type { PropertySaveData } from "@/types/crm";

const apiProperty: ApiProperty = {
  id: "prop_1",
  code: "LMK-001",
  type: "casa",
  address: "Calle 1",
  city: "Tijuana",
  neighborhood: "Centro",
  areaM2: 180,
  bedrooms: 3,
  bathrooms: 2,
  parking: 2,
  description: "Propiedad de prueba",
  coordinates: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  listings: [
    { id: "sale", operation: "venta", priceCents: 450_500_000, currency: "MXN", status: "activa" },
    { id: "rent", operation: "renta", priceCents: 2_500_000, currency: "USD", status: "borrador" },
  ],
  assignments: [{ userId: "user_real", name: "Asesor real", assignedAt: "2026-01-01T00:00:00.000Z" }],
  photos: [
    { id: "photo_2", url: "/api/media/private/2", position: 2, isPrimary: false, bytes: 200 },
    { id: "photo_1", url: "/api/media/private/1", position: 1, isPrimary: true, bytes: 100 },
  ],
  owners: [{ parteId: "party_1", name: "Titular", kind: "moral", ownershipPercent: 100, validFrom: null, validTo: null }],
};

const saveData: PropertySaveData = {
  code: "LMK-002",
  type: "Departamento",
  address: "Calle 2",
  city: "Tijuana",
  neighborhood: "Zona Río",
  areaM2: null,
  bedrooms: null,
  bathrooms: null,
  parking: null,
  description: null,
  coordinates: null,
  listings: [
    { operation: "Venta", priceCents: 650_000_000, currency: "MXN", status: "borrador" },
    { operation: "Renta", priceCents: 250_000_000, currency: "USD", status: "borrador" },
  ],
  advisorIds: ["user_real"],
  photos: [],
};

describe("mapeo canónico de propiedades", () => {
  it("conserva todas las publicaciones y sus monedas", () => {
    const property = apiPropertyToFrontend(apiProperty);
    expect(property.listings).toHaveLength(2);
    expect(property.listings[1]).toMatchObject({ operation: "Renta", currency: "USD", priceCents: 2_500_000 });
    expect(property.currency).toBe("MXN");
    expect(primaryListing(property)?.id).toBe("sale");
  });

  it("ordena fotografías sin mutar la respuesta y conserva titulares y asignaciones", () => {
    const property = apiPropertyToFrontend(apiProperty);
    expect(apiProperty.photos.map((photo) => photo.id)).toEqual(["photo_2", "photo_1"]);
    expect(property.photos.map((photo) => photo.id)).toEqual(["photo_1", "photo_2"]);
    expect(property.owners[0]?.parteId).toBe("party_1");
    expect(property.assignments[0]?.userId).toBe("user_real");
    expect(property.coordinates).toBeNull();
  });

  it("no inventa coordenadas ni fotografías", () => {
    const property = apiPropertyToFrontend({ ...apiProperty, photos: [], coordinates: null });
    expect(property.photos).toEqual([]);
    expect(property.images).toEqual([]);
    expect(property.coordinates).toBeNull();
  });
});

describe("dinero y payloads", () => {
  it("convierte decimales a centavos sin errores binarios", () => {
    expect(parseMoneyToCents("0.29")).toBe(29);
    expect(parseMoneyToCents("6500000.10")).toBe(650_000_010);
    expect(parseMoneyToCents("1.239")).toBeNull();
    expect(parseMoneyToCents("-1")).toBeNull();
  });

  it("muestra la moneda real y no suma ni convierte divisas", () => {
    expect(formatMoney(2_500_000, "USD")).toBe("$25,000 USD");
    expect(formatMoney(450_500_000, "MXN")).toBe("$4,505,000 MXN");
  });

  it("crea la propiedad con la primera publicación y parchea sólo datos físicos", () => {
    const create = propertyCreatePayload(saveData);
    expect(create.listing).toEqual({ operation: "venta", priceCents: 650_000_000, currency: "MXN" });
    expect(propertyPatchPayload(saveData)).not.toHaveProperty("listing");
    expect(propertyPatchPayload(saveData)).not.toHaveProperty("organizationId");
  });
});
