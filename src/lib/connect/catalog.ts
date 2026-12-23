export const CONNECT_INVENTORY_TYPES = ["producto", "inmueble"] as const;
export type ConnectInventoryType = (typeof CONNECT_INVENTORY_TYPES)[number];

/** El plugin se ejecuta en otro dominio: toda URL de media debe ser absoluta. */
export function absoluteConnectAssetUrl(value: string, crmBaseUrl: string): string | null {
  try {
    const url = new URL(value, `${crmBaseUrl.replace(/\/+$/, "")}/`);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

function normalizedKey(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

/** Las claves las escribe el formulario del catálogo, con acentos y variantes. */
export function connectFeature(
  characteristics: Record<string, string> | null | undefined,
  ...names: string[]
): string {
  for (const [key, value] of Object.entries(characteristics ?? {})) {
    if (names.includes(normalizedKey(key)) && String(value ?? "").trim()) return String(value).trim();
  }
  return "";
}

const PRIVATE_FEATURE = /^_|owner|supplierid|propietari|dueno|intern[ao]|comision|costo|asesor/;

/** La ficha del CRM también guarda propietario, notas internas y claves técnicas: eso no sale a la web. */
export function publicFeatures(
  characteristics: Record<string, string> | null | undefined
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(characteristics ?? {}).filter(([key]) => !PRIVATE_FEATURE.test(normalizedKey(key)))
  );
}

/** La categoría se toma del campo tipado que usa hoy el formulario del catálogo. */
export function connectCatalogCategory(
  tipo: string,
  characteristics: Record<string, string> | null | undefined
): string {
  const wanted = tipo === "inmueble"
    ? ["subtipo", "tipo de propiedad"]
    : ["categoria", "category"];
  return connectFeature(characteristics, ...wanted) || "Sin categoría";
}
