import { CONNECT_ARCHIVED_STATES } from "@/lib/connect/publication-rules";
import { hasInventoryCode, inventoryCodeFromId } from "@/lib/catalog/code";
import { toChannelProperty, type ChannelPropertySource } from "@/lib/global-channel/property";
import type { InventoryMode } from "@/lib/inventory-settings";
import { formatMoneyCents } from "@/lib/money";

/** Landing pública del inventario: `/inventario/{negocio}`. */
export const LANDING_PAGE_SIZE = 24;

/** Lo que el CRM necesita para el botón «Compartir inventario». */
export type InventoryLanding = { enabled: boolean; path: string; /** El público puede mandar propiedades para que se revisen. */ submissions: boolean };

export function inventoryLandingPath(slug: string): string {
  return `/inventario/${encodeURIComponent(slug)}`;
}

/** El tipo de inventario elegido en Ajustes manda también en la página pública. */
export function landingTypes(mode: InventoryMode): string[] {
  if (mode === "productos") return ["producto"];
  if (mode === "propiedades") return ["inmueble"];
  return ["inmueble", "producto"];
}

/** Vendido, rentado, retirado y borrador nunca salen. */
export const LANDING_HIDDEN_STATES: string[] = [...CONNECT_ARCHIVED_STATES];

/** Solo una imagen propia o por HTTP(S); el valor lo escribe un miembro. */
export function landingLogo(url: string | null | undefined): string | null {
  const value = url?.trim() ?? "";
  return /^(https?:\/\/|\/(?!\/))/i.test(value) ? value : null;
}

export function landingPage(value: unknown, total: number): number {
  const last = Math.max(1, Math.ceil(total / LANDING_PAGE_SIZE));
  const page = typeof value === "string" && /^\d{1,6}$/.test(value) ? Number(value) : 1;
  return Math.min(Math.max(1, page), last);
}

const normalize = (value: string) =>
  value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/**
 * El formulario rellena «Ubicación» con la calle cuando no hay colonia. La
 * calle no se publica: es la dirección de alguien.
 */
function withoutStreet(characteristics: Record<string, string> | null): Record<string, string> | null {
  const entries = Object.entries(characteristics ?? {});
  const street = normalize(String(entries.find(([key]) => normalize(key) === "calle")?.[1] ?? ""));
  if (!street) return characteristics;
  return Object.fromEntries(
    entries.filter(([key, value]) => normalize(key) !== "ubicacion" || !normalize(String(value ?? "")).includes(street))
  );
}

/**
 * Lo único que sale a la página pública. Es una lista cerrada: propietario,
 * comisión, asesor, contacto, calle, costos y observaciones internas viven en
 * la misma ficha y no deben llegar aquí.
 */
export function toLandingItem(product: ChannelPropertySource) {
  const characteristics = withoutStreet(product.caracteristicas);
  const base = toChannelProperty({ ...product, caracteristicas: characteristics }, [], { crmBaseUrl: "", siteUrl: "" });
  const read = (...keys: string[]) =>
    String(Object.entries(characteristics ?? {}).find(([key]) => keys.includes(normalize(key)))?.[1] ?? "").trim();
  const specs = [
    { label: "Recámaras", value: base.recamaras },
    { label: "Baños", value: base.banos },
    { label: "Autos", value: base.estacionamientos },
    { label: "Construcción", value: base.construccion_m2, unit: "m²" },
    { label: "Terreno", value: base.terreno_m2, unit: "m²" },
  ].flatMap(({ label, value, unit }) =>
    value ? [{ label, value: `${value.toLocaleString("es-MX")}${unit ? ` ${unit}` : ""}` }] : []
  );
  return {
    id: base.id,
    title: base.title,
    code: hasInventoryCode(characteristics) ? read("codigo", "code") : inventoryCodeFromId(product.id),
    price: product.price > 0 ? formatMoneyCents(product.price, product.currency) : null,
    kind: [base.tipo, base.operacion].filter(Boolean).join(" · "),
    location: base.ubicacion,
    reserved: product.estado === "reservado",
    specs,
    financing: read("financiamiento"),
    amenities: base.amenidades,
    description: base.descripcion.trim(),
  };
}

export type LandingItem = ReturnType<typeof toLandingItem>;
export type LandingPhoto = { url: string; alt: string };
