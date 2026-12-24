import { absoluteConnectAssetUrl } from "@/lib/connect/catalog";
import { withCombinedBathrooms } from "@/lib/catalog/bathrooms";
import { matchesConnectPublicationRules } from "@/lib/connect/publication-rules";

export type ChannelRule = { organizationId: string; productId: string | null; included: boolean };

export function isOrganizationIncluded(rules: ChannelRule[], organizationId: string): boolean {
  return rules.find((r) => r.productId === null && r.organizationId === organizationId)?.included ?? true;
}

/**
 * La regla del artículo manda sobre la de su negocio. Sin regla propia, un
 * inmueble sigue a su negocio y un producto queda fuera: se enciende uno por uno.
 */
export function isItemIncluded(
  rules: ChannelRule[],
  item: { organizationId: string; id: string; tipo: string }
): boolean {
  return (
    rules.find((r) => r.productId === item.id)?.included ??
    (item.tipo === "inmueble" && isOrganizationIncluded(rules, item.organizationId))
  );
}

/**
 * «Publicable»: artículo cotizable cuyo estado no es vendido, rentado, retirado
 * ni borrador. Es la misma regla que ya usa WordPress Connect.
 */
export function isPublishable(product: {
  id: string;
  tipo: string;
  estado: string | null;
  available: boolean | null;
  caracteristicas: Record<string, string> | null;
}): boolean {
  return matchesConnectPublicationRules(product, { tipos: ["inmueble", "producto"] });
}

function normalizeKey(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

/** Las claves de `caracteristicas` las escribe el formulario, con acentos y variantes. */
function reader(characteristics: Record<string, string> | null) {
  const map = new Map(
    Object.entries(withCombinedBathrooms(characteristics) ?? {}).map(([key, value]) => [normalizeKey(key), String(value ?? "").trim()])
  );
  const text = (...keys: string[]) => keys.map((key) => map.get(key)).find(Boolean) ?? "";
  const number = (...keys: string[]) => {
    const match = /\d+(?:\.\d+)?/.exec(text(...keys).replace(/,/g, ""));
    return match ? Number(match[0]) : null;
  };
  return { text, number };
}

export function propertySlug(name: string, id: string): string {
  const base = normalizeKey(name).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  // El sufijo evita que dos negocios con un «Romano» compartan dirección.
  const suffix = id.replace(/[^a-zA-Z0-9]/g, "").slice(-8).toLowerCase();
  return `${base || "propiedad"}-${suffix}`;
}

export type ChannelPropertySource = {
  id: string;
  tipo: string;
  name: string;
  price: number;
  currency: string;
  estado: string;
  caracteristicas: Record<string, string> | null;
  description: string | null;
  shortDescription: string | null;
  longDescription: string | null;
};

/**
 * Contrato público de una propiedad. Lista cerrada a propósito: de
 * `caracteristicas` solo salen las claves nombradas aquí, porque la ficha
 * también guarda propietario y observaciones internas.
 */
export function toChannelProperty(
  product: ChannelPropertySource,
  imagePaths: string[],
  opts: { crmBaseUrl: string; siteUrl: string }
) {
  const { text, number } = reader(product.caracteristicas);
  const place = [text("colonia"), text("ciudad", "municipio")].filter(Boolean).join(", ");
  const ubicacion = place || text("ubicacion");
  const subtipo = text("subtipo", "tipo de propiedad");
  const slug = propertySlug(product.name, product.id);
  const images = imagePaths
    .map((path) => absoluteConnectAssetUrl(path, opts.crmBaseUrl))
    .filter((url): url is string => url !== null);
  return {
    id: product.id,
    slug,
    clase: product.tipo,
    title: product.name,
    subtitle: product.shortDescription?.trim() || [subtipo, ubicacion].filter(Boolean).join(" · "),
    ubicacion,
    // La BD guarda centavos y el contrato pide pesos. 0 = sin precio capturado.
    precio: product.price > 0 ? product.price / 100 : null,
    moneda: product.currency,
    operacion: text("operacion"),
    tipo: subtipo,
    estado: product.estado,
    descripcion: product.description ?? product.longDescription ?? product.shortDescription ?? "",
    recamaras: number("recamaras"),
    banos: number("banos"),
    estacionamientos: number("autos", "estacionamiento", "estacionamientos"),
    construccion_m2: number("superficie de construccion", "superficie", "m2"),
    terreno_m2: number("superficie de terreno"),
    amenidades: text("amenidades"),
    image: images[0] ?? null,
    images,
    url: `${opts.siteUrl.replace(/\/+$/, "")}/propiedades.html?slug=${encodeURIComponent(slug)}`,
  };
}

export type ChannelProperty = ReturnType<typeof toChannelProperty>;
