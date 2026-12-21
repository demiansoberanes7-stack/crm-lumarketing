export type GoogleMapsLocationInput = {
  canonicalUrl: string;
  query: string | null;
  latitude: string | null;
  longitude: string | null;
};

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
  const point = atPoint ?? dataPoint;
  if (point) {
    latitude = point[1] ?? null;
    longitude = point[2] ?? null;
  }

  const queryPoint = (query ?? params.get("ll") ?? params.get("center"))?.match(/^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (!point && queryPoint) {
    latitude = queryPoint[1] ?? null;
    longitude = queryPoint[2] ?? null;
    query = null;
  }

  if (!query) {
    const place = url.pathname.match(/\/maps\/(?:place|search)\/([^/]+)/i);
    if (place?.[1]) query = decodePlace(place[1]);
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
