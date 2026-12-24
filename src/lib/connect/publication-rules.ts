import { CONNECT_INVENTORY_TYPES, connectCatalogCategory, connectFeature, type ConnectInventoryType } from "@/lib/connect/catalog";

export type ConnectPublishRules = Record<string, unknown>;
export type ConnectPublishCandidate = {
  id: string;
  tipo: string;
  estado: string | null;
  caracteristicas: Record<string, string> | null;
  available?: boolean | null;
};

/** Estados que se consideran archivados: no se publican aunque el rules los pida. */
export const CONNECT_ARCHIVED_STATES = ["vendido", "rentado", "retirado", "borrador"] as const;

export function connectInventoryTypesForRules(rules: ConnectPublishRules): ConnectInventoryType[] {
  if (!Array.isArray(rules.tipos)) return ["inmueble"];
  return rules.tipos.filter((value): value is ConnectInventoryType =>
    typeof value === "string" && CONNECT_INVENTORY_TYPES.includes(value as ConnectInventoryType)
  );
}

export function matchesConnectPublicationRules(
  product: ConnectPublishCandidate,
  rules: ConnectPublishRules
): boolean {
  if (!connectInventoryTypesForRules(rules).includes(product.tipo as ConnectInventoryType)) return false;
  if (product.available === false) return false;
  const estado = product.estado ?? "disponible";
  if ((CONNECT_ARCHIVED_STATES as readonly string[]).includes(estado)) return false;

  if (Array.isArray(rules.estados) && rules.estados.length && !rules.estados.includes(estado)) return false;
  if (Array.isArray(rules.categorias) && rules.categorias.length) {
    const category = connectCatalogCategory(product.tipo, product.caracteristicas).toLocaleLowerCase();
    if (!rules.categorias.some((value) => typeof value === "string" && value.toLocaleLowerCase() === category)) return false;
  }
  if (Array.isArray(rules.operaciones) && rules.operaciones.length) {
    const operation = connectFeature(product.caracteristicas, "operacion").toLocaleLowerCase();
    if (!rules.operaciones.some((value) => typeof value === "string" && operation.includes(value.toLocaleLowerCase()))) return false;
  }
  if (Array.isArray(rules.excluidos) && rules.excluidos.includes(product.id)) return false;

  const selected = Array.isArray(rules.seleccionados) ? rules.seleccionados : [];
  if (rules.modo === "seleccionados" && selected.length === 0) return false;
  if (selected.length && !selected.includes(product.id)) return false;
  if (rules.soloDestacadas === true && product.caracteristicas?.Destacada !== "true") return false;
  return true;
}
