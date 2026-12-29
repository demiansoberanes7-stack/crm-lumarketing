import { providerFetch } from "@/server/providers/fetch";
import { isGoogleMapsUrl, parseGoogleMapsLocationUrl, type GoogleMapsLocationInput } from "@/lib/google-maps-location";

const GOOGLE_MAP_HOSTS = new Set(["maps.app.goo.gl", "goo.gl", "google.com", "www.google.com", "maps.google.com"]);

function isAllowedGoogleRedirect(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && GOOGLE_MAP_HOSTS.has(url.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/** Resolve only official Google Maps short links; every redirect is host-checked. */
export async function resolveGoogleMapsLocationUrl(raw: string): Promise<GoogleMapsLocationInput | null> {
  const input = raw.trim();
  if (!isGoogleMapsUrl(input)) return null;
  let current = new URL(input);
  const short = current.hostname.toLowerCase() === "maps.app.goo.gl" || current.hostname.toLowerCase() === "goo.gl";
  if (!short) return parseGoogleMapsLocationUrl(current.toString());

  for (let hop = 0; hop < 6; hop += 1) {
    const response = await providerFetch("google_maps", current, {
      method: "GET",
      redirect: "manual",
      headers: { accept: "text/html,application/xhtml+xml" },
      signal: AbortSignal.timeout(7000),
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      await response.body?.cancel();
      if (!location) return null;
      const next = new URL(location, current);
      if (!isAllowedGoogleRedirect(next.toString())) return null;
      current = next;
      const parsed = parseGoogleMapsLocationUrl(current.toString());
      if (parsed) return parsed;
      continue;
    }
    await response.body?.cancel();
    return response.ok ? parseGoogleMapsLocationUrl(current.toString()) : null;
  }
  return parseGoogleMapsLocationUrl(current.toString());
}
