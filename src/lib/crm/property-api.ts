import type { PropertyListingInput, PropertySaveData } from "@/types/crm";
import {
  propertyCreatePayload,
  propertyPatchPayload,
} from "@/lib/crm/property-mapping";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export async function apiRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const body = await response.json().catch(() => null) as
    | (T & { error?: { code?: string; message?: string } })
    | null;
  if (!response.ok) {
    throw new ApiError(
      response.status,
      body?.error?.code ?? "request_failed",
      body?.error?.message ?? "No se pudo completar la operación",
    );
  }
  if (!body) throw new ApiError(response.status, "invalid_response", "Respuesta inválida del servidor");
  return body;
}

const jsonInit = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export async function savePropertyOnServer(
  data: PropertySaveData,
  propertyId?: string,
): Promise<string> {
  if (!propertyId) {
    const result = await apiRequest<{ id: string }>("/api/propiedades", jsonInit("POST", propertyCreatePayload(data)));
    return result.id;
  }
  await apiRequest("/api/propiedades/:id".replace(":id", encodeURIComponent(propertyId)), jsonInit("PATCH", propertyPatchPayload(data)));
  return propertyId;
}

export async function createListing(propertyId: string, listing: PropertyListingInput) {
  return apiRequest<{ listingId: string }>(
    `/api/propiedades/${encodeURIComponent(propertyId)}/publicaciones`,
    jsonInit("POST", {
      operation: listing.operation === "Renta" ? "renta" : "venta",
      priceCents: listing.priceCents,
      currency: listing.currency,
    }),
  );
}

export async function updateListing(listing: PropertyListingInput) {
  if (!listing.id) throw new Error("La publicación no tiene identificador");
  return apiRequest(`/api/publicaciones/${encodeURIComponent(listing.id)}`, jsonInit("PATCH", {
    priceCents: listing.priceCents,
    currency: listing.currency,
    expectedPriceCents: listing.originalPriceCents,
    expectedCurrency: listing.originalCurrency,
  }));
}

export async function transitionListing(
  listing: PropertyListingInput,
  status: PropertyListingInput["status"],
  reason: string | null,
) {
  if (!listing.id) throw new Error("La publicación no tiene identificador");
  return apiRequest(`/api/publicaciones/${encodeURIComponent(listing.id)}/estado`, jsonInit("PATCH", {
    expectedStatus: listing.originalStatus ?? listing.status,
    status,
    reason,
  }));
}

export async function assignAdvisor(propertyId: string, userId: string) {
  return apiRequest(`/api/propiedades/${encodeURIComponent(propertyId)}/asignaciones`, jsonInit("POST", { userId }));
}

export async function endAdvisorAssignment(propertyId: string, userId: string) {
  return apiRequest(`/api/propiedades/${encodeURIComponent(propertyId)}/asignaciones/${encodeURIComponent(userId)}`, { method: "DELETE" });
}

export async function uploadPropertyPhoto(propertyId: string, file: File, altText?: string) {
  const form = new FormData();
  form.append("file", file);
  if (altText) form.append("altText", altText);
  return apiRequest(`/api/propiedades/${encodeURIComponent(propertyId)}/fotos`, { method: "POST", body: form });
}

export async function deletePropertyPhotoOnServer(photoId: string) {
  return apiRequest(`/api/fotos/${encodeURIComponent(photoId)}`, { method: "DELETE" });
}

export async function assignOwner(
  propertyId: string,
  owner: { parteId: string; ownershipPercent: number | null; validFrom: string | null; validTo: string | null },
) {
  return apiRequest(`/api/propiedades/${encodeURIComponent(propertyId)}/titulares`, jsonInit("POST", owner));
}

export async function removeOwner(propertyId: string, parteId: string) {
  return apiRequest(`/api/propiedades/${encodeURIComponent(propertyId)}/titulares/${encodeURIComponent(parteId)}`, { method: "DELETE" });
}

export async function createParty(name: string, kind: "fisica" | "moral") {
  return apiRequest<{ parte: { id: string; name: string; kind: "fisica" | "moral" } }>("/api/partes", jsonInit("POST", { name, kind }));
}
