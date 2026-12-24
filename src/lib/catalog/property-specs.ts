import type { FichaDesign } from "@/lib/business-settings";

export type PropertySpecKey = "surface" | "rooms" | "bathrooms" | "parking";
export type PropertySpec = { key: PropertySpecKey; label: string; value: string };

const SPEC_FIELDS: Array<{ key: PropertySpecKey; label: string; aliases: string[]; visibility: keyof Pick<FichaDesign, "showSurface" | "showRooms" | "showBathrooms" | "showParking"> }> = [
  { key: "surface", label: "Superficie", aliases: ["m²", "m2", "superficie"], visibility: "showSurface" },
  { key: "rooms", label: "Recámaras", aliases: ["recámaras", "recamaras", "recs"], visibility: "showRooms" },
  { key: "bathrooms", label: "Baños", aliases: ["baños", "banos"], visibility: "showBathrooms" },
  { key: "parking", label: "Autos", aliases: ["autos", "estacionamiento"], visibility: "showParking" },
];

function normalizeKey(value: string): string {
  return value.trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es-MX");
}

const COORDINATE_KEYS = new Set(["latitud", "latitude", "lat", "longitud", "longitude", "lon", "lng", "_enlacegooglemaps"]);

/** Las coordenadas y el enlace de Google Maps se guardan para el mapa, pero no se leen como un dato de la ficha. */
export function isCoordinateKey(key: string): boolean {
  return COORDINATE_KEYS.has(normalizeKey(key));
}

export function propertySpecs(
  characteristics: Record<string, string> | null | undefined,
  design?: Pick<FichaDesign, "showSurface" | "showRooms" | "showBathrooms" | "showParking">
): PropertySpec[] {
  const entries = Object.entries(characteristics ?? {});
  return SPEC_FIELDS.map((field) => {
    if (design && !design[field.visibility]) return { key: field.key, label: field.label, value: "—" };
    const aliases = field.aliases.map(normalizeKey);
    const match = entries.find(([name]) => aliases.includes(normalizeKey(name)));
    return { key: field.key, label: field.label, value: match?.[1] || "—" };
  });
}
