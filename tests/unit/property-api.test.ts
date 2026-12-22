import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  apiRequest,
  assignAdvisor,
  createListing,
  deletePropertyPhotoOnServer,
  endAdvisorAssignment,
  savePropertyOnServer,
  transitionListing,
  updateListing,
  uploadPropertyPhoto,
} from "@/lib/crm/property-api";
import type { PropertyListingInput, PropertySaveData } from "@/types/crm";

const data: PropertySaveData = {
  code: "LMK-API",
  type: "Casa",
  address: "Calle API",
  city: "Tijuana",
  neighborhood: "Centro",
  areaM2: null,
  bedrooms: null,
  bathrooms: null,
  parking: null,
  description: null,
  coordinates: null,
  listings: [{ operation: "Venta", priceCents: 100_000_000, currency: "MXN", status: "borrador" }],
  advisorIds: [],
  photos: [],
};

const listing: PropertyListingInput = {
  id: "pub_1",
  operation: "Venta",
  priceCents: 125_000_000,
  currency: "USD",
  status: "activa",
  originalStatus: "borrador",
  originalPriceCents: 100_000_000,
  originalCurrency: "MXN",
};

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => Response.json({ ok: true }));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => vi.unstubAllGlobals());

describe("cliente API de propiedades", () => {
  it("crea y edita contra los endpoints existentes", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ id: "prop_new" }, { status: 201 }));
    await expect(savePropertyOnServer(data)).resolves.toBe("prop_new");
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/propiedades");
    expect(fetchMock.mock.calls[0]?.[1].method).toBe("POST");

    await expect(savePropertyOnServer(data, "prop_1")).resolves.toBe("prop_1");
    expect(fetchMock.mock.calls[1]?.[0]).toBe("/api/propiedades/prop_1");
    expect(JSON.parse(fetchMock.mock.calls[1]?.[1].body)).not.toHaveProperty("listing");
  });

  it("agrega otra operación sin sustituir la publicación original", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ listingId: "rent_1" }, { status: 201 }));
    await expect(createListing("prop_1", { ...listing, id: undefined, operation: "Renta" })).resolves.toEqual({ listingId: "rent_1" });
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/propiedades/prop_1/publicaciones");
    expect(JSON.parse(fetchMock.mock.calls[0]?.[1].body)).toEqual({ operation: "renta", priceCents: 125_000_000, currency: "USD" });
  });

  it("envía precio, moneda y valores esperados al editar", async () => {
    await updateListing(listing);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/publicaciones/pub_1");
    expect(JSON.parse(fetchMock.mock.calls[0]?.[1].body)).toEqual({
      priceCents: 125_000_000,
      currency: "USD",
      expectedPriceCents: 100_000_000,
      expectedCurrency: "MXN",
    });
  });

  it("envía el estado esperado y el motivo al transicionar", async () => {
    await transitionListing(listing, "activa", "Reapertura autorizada");
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/publicaciones/pub_1/estado");
    expect(JSON.parse(fetchMock.mock.calls[0]?.[1].body)).toEqual({ expectedStatus: "borrador", status: "activa", reason: "Reapertura autorizada" });
  });

  it("usa IDs reales para asignaciones y eliminaciones", async () => {
    await assignAdvisor("prop_1", "user_real");
    await endAdvisorAssignment("prop_1", "user_real");
    await deletePropertyPhotoOnServer("photo_1");
    expect(fetchMock.mock.calls.map((call) => [call[0], call[1].method])).toEqual([
      ["/api/propiedades/prop_1/asignaciones", "POST"],
      ["/api/propiedades/prop_1/asignaciones/user_real", "DELETE"],
      ["/api/fotos/photo_1", "DELETE"],
    ]);
  });

  it("sube fotografías como multipart, no como simulación local", async () => {
    const file = new File(["image"], "foto.png", { type: "image/png" });
    await uploadPropertyPhoto("prop_1", file, "Fachada");
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(init.body).toBeInstanceOf(FormData);
    expect((init.body as FormData).get("file")).toBe(file);
    expect((init.body as FormData).get("altText")).toBe("Fachada");
  });

  it("propaga errores de autorización y conflictos del servidor", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ error: { code: "state_conflict", message: "Cambió la publicación" } }, { status: 409 }));
    await expect(apiRequest("/api/publicaciones/pub_1")).rejects.toMatchObject({ status: 409, code: "state_conflict" });
  });
});
