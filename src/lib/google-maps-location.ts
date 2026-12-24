export type GoogleMapsLocationInput = {
  canonicalUrl: string;
  query: string | null;
  latitude: string | null;
  longitude: string | null;
};

const POINT = /^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/;
const SHORT_MAP_HOSTS = new Set(["maps.app.goo.gl", "goo.gl"]);
const MAP_HOSTS = new Set([...SHORT_MAP_HOSTS, "google.com", "www.google.com", "maps.google.com"]);

export function isGoogleMapsUrl(value: string): boolean {
  try {
    const url = new URL(value.trim());
    const host = url.hostname.toLowerCase();
    return url.protocol === "https:" && MAP_HOSTS.has(host)
      && (SHORT_MAP_HOSTS.has(host) || /(?:^|\/)maps(?:\/|$)/i.test(url.pathname));
  } catch {
    return false;
  }
}

function decodePlace(value: string): string {
  try {
    return decodeURIComponent(value.replace(/\+/g, " ")).trim();
  } catch {
    return value.replace(/\+/g, " ").trim();
  }
}

export function parseGoogleMapsLocationUrl(value: string): GoogleMapsLocationInput | null {
  if (!isGoogleMapsUrl(value)) return null;
  const url = new URL(value.trim());
  const params = url.searchParams;
  let query = params.get("query") ?? params.get("q") ?? params.get("destination");
  let latitude: string | null = null;
  let longitude: string | null = null;

  const atPoint = url.pathname.match(/@(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/);
  const dataPoint = url.pathname.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  // «@» es el centro de la pantalla; «!3d!4d» es el pin de la propiedad.
  const point = dataPoint ?? atPoint;
  if (point) {
    latitude = point[1] ?? null;
    longitude = point[2] ?? null;
  }

  const queryPoint = (query ?? params.get("ll") ?? params.get("center"))?.match(POINT);
  if (!point && queryPoint) {
    latitude = queryPoint[1] ?? null;
    longitude = queryPoint[2] ?? null;
    query = null;
  }

  if (!query) {
    const place = url.pathname.match(/\/maps\/(?:place|search)\/([^/]+)/i);
    if (place?.[1]) query = decodePlace(place[1]);
  }

  // Un pin suelto llega como /maps/search/32.5,+-116.9
  const placePoint = !point && !queryPoint ? query?.match(POINT) : null;
  if (placePoint) {
    latitude = placePoint[1] ?? null;
    longitude = placePoint[2] ?? null;
    query = null;
  }

  const normalizedQuery = query ? decodePlace(query) : null;
  const latNumber = Number(latitude);
  const lonNumber = Number(longitude);
  const validPoint = latitude !== null && longitude !== null
    && Number.isFinite(latNumber) && latNumber >= -90 && latNumber <= 90
    && Number.isFinite(lonNumber) && lonNumber >= -180 && lonNumber <= 180;
  if (!validPoint) {
    latitude = null;
    longitude = null;
  }
  if (!normalizedQuery && !validPoint) return null;
  return { canonicalUrl: url.toString(), query: normalizedQuery, latitude, longitude };
}

/**
 * Ruta en Google Maps hasta la propiedad. Sin `origin`, Google Maps sale de la
 * ubicación del dispositivo que abre el enlace.
 */
export function googleMapsRouteUrl(input: {
  latitude?: string | null;
  longitude?: string | null;
  mapsUrl?: string | null;
  address?: string | null;
}): string | null {
  const mapsUrl = input.mapsUrl?.trim() ?? "";
  const linked = parseGoogleMapsLocationUrl(mapsUrl);
  const point = validPoint(input.latitude, input.longitude) ?? validPoint(linked?.latitude, linked?.longitude);
  const destination = point ?? (input.address?.trim() || linked?.query);
  if (destination) {
    return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}&travelmode=driving`;
  }
  // Un enlace corto sin más datos no se puede convertir en ruta: se abre tal cual.
  return /^https?:\/\//i.test(mapsUrl) ? mapsUrl : null;
}

function validPoint(latitude?: string | null, longitude?: string | null): string | null {
  if (!latitude?.trim() || !longitude?.trim()) return null;
  const lat = Number(latitude);
  const lon = Number(longitude);
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? `${lat},${lon}` : null;
}
