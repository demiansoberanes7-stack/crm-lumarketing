import type {
  Currency,
  OperationType,
  Property,
  PropertyAssignment,
  PropertyListing,
  PropertyOwner,
  PropertyPhoto,
  PropertySaveData,
  PropertyStatus,
  PropertyType,
} from "@/types/crm";

export type ApiProperty = {
  id: string;
  code: string;
  type: string;
  address: string;
  city: string;
  neighborhood: string;
  areaM2: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  parking: number | null;
  description: string | null;
  coordinates: { lat: number; lng: number } | null;
  createdAt: string;
  listings: Array<{
    id: string;
    operation: string;
    priceCents: number;
    currency: string;
    status: string;
    createdAt?: string;
  }>;
  assignments: Array<{ userId: string; name: string; assignedAt: string }>;
  photos: Array<{
    id: string;
    url: string;
    altText?: string | null;
    position: number;
    isPrimary: boolean;
    bytes: number;
  }>;
  owners?: Array<{
    parteId: string;
    name: string;
    kind: string;
    ownershipPercent: number | null;
    validFrom: string | null;
    validTo: string | null;
  }>;
};

export function mapTypeToFrontend(value: string): PropertyType {
  const types: Record<string, PropertyType> = {
    casa: "Casa",
    departamento: "Departamento",
    terreno: "Terreno",
    local: "Local",
  };
  return types[value] ?? "Casa";
}

export function mapTypeToApi(value: PropertyType): "casa" | "departamento" | "terreno" | "local" {
  const types: Record<PropertyType, "casa" | "departamento" | "terreno" | "local"> = {
    Casa: "casa",
    Departamento: "departamento",
    Terreno: "terreno",
    Local: "local",
  };
  return types[value];
}

export function mapOperationToFrontend(value: string): OperationType {
  return value === "renta" ? "Renta" : "Venta";
}

export function mapOperationToApi(value: OperationType): "venta" | "renta" {
  return value === "Renta" ? "renta" : "venta";
}

export function mapStatusToFrontend(value: string): PropertyStatus {
  const statuses: Record<string, PropertyStatus> = {
    borrador: "Borrador",
    activa: "Disponible",
    apartada: "Apartada",
    vendida: "Vendida",
    rentada: "Rentada",
    retirada: "Retirada",
    negociacion: "En negociación",
  };
  return statuses[value] ?? "Borrador";
}

export function mapListing(value: ApiProperty["listings"][number]): PropertyListing {
  return {
    id: value.id,
    operation: mapOperationToFrontend(value.operation),
    priceCents: value.priceCents,
    currency: value.currency === "USD" ? "USD" : "MXN",
    status: value.status as PropertyListing["status"],
    createdAt: value.createdAt ?? "",
  };
}

export function primaryListing(property: Pick<Property, "listings">): PropertyListing | undefined {
  return property.listings.find((listing) => listing.status === "activa")
    ?? property.listings.find((listing) => listing.status === "apartada")
    ?? property.listings[0];
}

export function apiPropertyToFrontend(property: ApiProperty): Property {
  const listings = property.listings.map(mapListing);
  const assignments: PropertyAssignment[] = property.assignments.map((assignment) => ({
    userId: assignment.userId,
    name: assignment.name,
    assignedAt: assignment.assignedAt,
  }));
  const owners: PropertyOwner[] = (property.owners ?? []).map((owner) => ({
    parteId: owner.parteId,
    name: owner.name,
    kind: owner.kind === "moral" ? "moral" : "fisica",
    ownershipPercent: owner.ownershipPercent,
    validFrom: owner.validFrom,
    validTo: owner.validTo,
  }));
  const photos: PropertyPhoto[] = [...property.photos]
    .sort((a, b) => a.position - b.position)
    .map((photo) => ({
      id: photo.id,
      url: photo.url,
      altText: photo.altText ?? null,
      position: photo.position,
      isPrimary: photo.isPrimary,
      bytes: photo.bytes,
    }));
  const main = primaryListing({ listings });
  return {
    id: property.id,
    code: property.code,
    title: `${mapTypeToFrontend(property.type)} en ${property.neighborhood}, ${property.city}`,
    type: mapTypeToFrontend(property.type),
    operation: main?.operation ?? "Venta",
    priceMXN: main ? main.priceCents / 100 : 0,
    currency: main?.currency ?? "MXN",
    listings,
    photos,
    assignments,
    owners,
    city: property.city,
    neighborhood: property.neighborhood,
    address: property.address,
    areaM2: property.areaM2 ?? 0,
    bedrooms: property.bedrooms ?? 0,
    bathrooms: property.bathrooms ?? 0,
    parking: property.parking ?? 0,
    status: main ? mapStatusToFrontend(main.status) : "Borrador",
    advisorId: assignments[0]?.userId ?? "",
    tags: [],
    images: photos.map((photo) => photo.url),
    description: property.description ?? "",
    amenities: [],
    viewsCount: 0,
    createdAt: property.createdAt.slice(0, 10),
    coordinates: property.coordinates,
    activities: [],
  };
}

export function parseMoneyToCents(value: string | number): number | null {
  const raw = String(value).trim();
  if (!raw) return null;
  if (!/^\d+(\.\d{0,2})?$/.test(raw)) return null;
  const [whole, fraction = ""] = raw.split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(cents) ? cents : null;
}

export function formatMoney(cents: number, currency: Currency = "MXN", compact = false): string {
  const amount = cents / 100;
  if (compact) {
    if (amount >= 1_000_000) {
      return `$${(amount / 1_000_000).toFixed(2).replace(/\.00$/, "")}M ${currency}`;
    }
    if (amount >= 1_000) {
      return `$${Math.round(amount / 1_000)}k ${currency}`;
    }
  }
  const formatted = new Intl.NumberFormat("es-MX", {
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount);
  return `$${formatted} ${currency}`;
}

export function propertyCreatePayload(data: PropertySaveData) {
  const listing = data.listings[0];
  if (!listing) throw new Error("Incluye al menos una publicación");
  return {
    property: {
      code: data.code,
      type: mapTypeToApi(data.type),
      address: data.address,
      city: data.city,
      neighborhood: data.neighborhood,
      areaM2: data.areaM2,
      bedrooms: data.bedrooms,
      bathrooms: data.bathrooms,
      parking: data.parking,
      description: data.description,
      coordinates: data.coordinates,
    },
    listing: {
      operation: mapOperationToApi(listing.operation),
      priceCents: listing.priceCents,
      currency: listing.currency,
    },
  };
}

export function propertyPatchPayload(data: PropertySaveData) {
  return {
    property: {
      code: data.code,
      type: mapTypeToApi(data.type),
      address: data.address,
      city: data.city,
      neighborhood: data.neighborhood,
      areaM2: data.areaM2,
      bedrooms: data.bedrooms,
      bathrooms: data.bathrooms,
      parking: data.parking,
      description: data.description,
      coordinates: data.coordinates,
    },
  };
}
