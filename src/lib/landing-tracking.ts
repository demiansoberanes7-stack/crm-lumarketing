import { CLICK_KEYS, TRACKING_KEYS } from "@/lib/attribution";

/**
 * De dónde llegó la visita, solo durante esa pestaña: los enlaces internos no
 * llevan los UTM, así que se recuerdan hasta que la persona pide atención.
 */
export type LandingTracking = Partial<Record<(typeof TRACKING_KEYS)[number] | "click_id" | "click_id_type" | "path", string>>;

export function readTracking(href: string): LandingTracking | null {
  const url = new URL(href);
  const found: LandingTracking = {};
  for (const key of TRACKING_KEYS) {
    const value = url.searchParams.get(key)?.trim();
    if (value) found[key] = value.slice(0, 255);
  }
  for (const key of CLICK_KEYS) {
    const value = url.searchParams.get(key)?.trim();
    if (value) { found.click_id = value.slice(0, 255); found.click_id_type = key; break; }
  }
  return Object.keys(found).length ? { ...found, path: url.pathname.slice(0, 512) } : null;
}

const key = (slug: string) => `origen:${slug}`;

/** Un enlace nuevo con campaña reemplaza al anterior; navegar sin ella no lo borra. */
export function rememberTracking(slug: string): void {
  try {
    const found = readTracking(window.location.href);
    if (found) sessionStorage.setItem(key(slug), JSON.stringify(found));
  } catch { /* navegación privada */ }
}

export function recallTracking(slug: string): LandingTracking | null {
  try {
    return readTracking(window.location.href) ?? (JSON.parse(sessionStorage.getItem(key(slug)) ?? "null") as LandingTracking | null);
  } catch {
    return null;
  }
}
