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

/** La categoría se toma del campo tipado que usa hoy el formulario del catálogo. */
export function connectCatalogCategory(
  tipo: string,
  characteristics: Record<string, string> | null | undefined
): string {
  const wanted = tipo === "inmueble"
    ? ["subtipo", "tipo de propiedad"]
    : ["categoria", "category"];
  for (const [key, value] of Object.entries(characteristics ?? {})) {
    if (wanted.includes(normalizedKey(key)) && value.trim()) return value.trim();
  }
  return "Sin categoría";
}
