import { whatsappLink } from "@/lib/whatsapp-link";
import { withAdvisor } from "@/lib/landing-metrics";
import { CONNECT_ARCHIVED_STATES } from "@/lib/connect/publication-rules";
import { hasInventoryCode, inventoryCodeFromId } from "@/lib/catalog/code";
import { toChannelProperty, type ChannelPropertySource } from "@/lib/global-channel/property";
import type { InventoryMode } from "@/lib/inventory-settings";
import { formatMoneyCents } from "@/lib/money";

/** Landing pública del inventario: `/inventario/{negocio}`. */
export const LANDING_PAGE_SIZE = 24;

/** Lo que el CRM necesita para el botón «Compartir inventario». */
export type InventoryLanding = { enabled: boolean; path: string; /** La misma página con dirección corta. */ short: string; /** El público puede mandar propiedades para que se revisen. */ submissions: boolean; /** El público puede pedir ser asesor. */ recruits: boolean; /** WhatsApp de la marca, con lada de país: se usa si el asesor no guardó el suyo. Vacío: sin botón. */ whatsapp: string; /** Google Analytics de la página (`G-…`). Vacío: no se mide. */ analyticsId: string };

/** El ID de medición de Google Analytics, o vacío si no lo es. */
export function measurementId(value: unknown): string {
  const id = typeof value === "string" ? value.trim().toUpperCase() : "";
  return /^G-[A-Z0-9]{4,20}$/.test(id) ? id : "";
}

/** El enlace propio de quien comparte. */
export type MyLanding = { code: string; /** Dirección corta de su catálogo. */ short: string; /** Vacío: abre el del negocio. */ whatsapp: string };

/** Deja el número como lo pide WhatsApp: solo dígitos y con país. Diez dígitos son de México; vacío si no es un teléfono. */
export function landingWhatsapp(value: unknown): string {
  if (typeof value !== "string" || !/^\+?[\d\s().-]+$/.test(value.trim())) return "";
  const number = whatsappLink(value).split("/").pop() ?? "";
  // Un número de México con un dígito de más o de menos abriría el chat de nadie.
  return number.length <= 15 && (!number.startsWith("52") || number.length === 12) ? number : "";
}

/** Chat con el negocio que ya dice de qué propiedad se trata. Nulo sin número: entonces no hay botón. */
export function landingWhatsappUrl(number: string, item: { title: string }, itemUrl: string): string | null {
  if (!number) return null;
  const text = `Hola, me interesa: ${item.title}\n${itemUrl}`;
  return `${whatsappLink(number)}?text=${encodeURIComponent(text)}`;
}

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

/** Página pública de una propiedad, para el campo «Sitio web» de su ficha. */
export type PropertyPage = { /** Nulo: hoy no tiene página. */ url: string | null; /** A quién le llegan los mensajes, o por qué no hay enlace. */ note: string };

export function propertyPage(input: {
  landing: Pick<InventoryLanding, "enabled" | "whatsapp">;
  origin: string;
  /** Dirección corta de la ficha. */
  short: string;
  product: { id: string; available: boolean; estado: string };
  /** El enlace de quien recibe los mensajes. Nulo: la propiedad no tiene asesor. */
  advisor: Pick<MyLanding, "code" | "whatsapp"> | null;
  /** Es su asesor asignado: la dirección corta ya abre con él, sin clave. */
  assigned: boolean;
}): PropertyPage {
  const { landing, product, advisor } = input;
  if (!landing.enabled) return { url: null, note: "Se llena solo al activar tu página en «Compartir inventario»." };
  if (!product.available || LANDING_HIDDEN_STATES.includes(product.estado)) {
    return { url: null, note: "Sin enlace: esta propiedad no está publicada en tu página." };
  }
  const path = withAdvisor(input.short, input.assigned ? null : advisor?.code ?? null);
  const general = landing.whatsapp ? "los mensajes llegan al WhatsApp de la marca." : "la página no muestra botón de WhatsApp.";
  return {
    url: new URL(path, input.origin).href,
    note: landingWhatsapp(advisor?.whatsapp)
      ? "Quien lo abra le escribe al WhatsApp del asesor."
      : advisor
        ? `El asesor no ha guardado su WhatsApp en «Compartir inventario»: ${general}`
        : `Sin asesor asignado: ${general}`,
  };
}
