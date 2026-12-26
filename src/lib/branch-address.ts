import { isGoogleMapsUrl } from "@/lib/google-maps-location";

/**
 * Una sucursal guarda dirección y enlace de Google Maps en el mismo campo: el
 * enlace conserva el punto exacto y el texto se lee. Aquí se separan.
 */
export function splitBranchAddress(address: string | null | undefined): { text: string; mapsUrl: string | null } {
  const words = (address ?? "").trim().split(/\s+/).filter(Boolean);
  const mapsUrl = words.find(isGoogleMapsUrl) ?? null;
  return { text: words.filter((word) => word !== mapsUrl).join(" ").replace(/[\s·,]+$/, ""), mapsUrl };
}

export const joinBranchAddress = (text: string, mapsUrl: string | null): string =>
  [text.trim(), mapsUrl].filter(Boolean).join(" ");

/** A dónde lleva «Ver en Google Maps»: el enlace pegado o, sin él, la búsqueda del texto. */
export function branchMapHref(address: string | null | undefined): string | null {
  const { text, mapsUrl } = splitBranchAddress(address);
  if (mapsUrl) return mapsUrl;
  return text ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(text)}` : null;
}
