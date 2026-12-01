import { and, desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { CONNECT_PRIVATE_FIELDS } from "@/lib/connect/contract";
import { galleryByProducts, primaryImagesByProducts } from "@/server/catalog/images";
import type { ConnectAuth } from "./auth";

const ALLOWED = new Set([
  "id", "name", "descripcion", "tipo", "estado", "precio", "moneda",
  "caracteristicas", "fotoPrincipal", "galeria", "disponibilidad", "destacada",
]);

export type PublicProperty = Record<string, unknown> & { id: string };

function pick(row: Record<string, unknown>, fields: Set<string>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    if (!ALLOWED.has(key)) continue;
    if ((CONNECT_PRIVATE_FIELDS as readonly string[]).includes(key)) continue;
    if (!fields.has(key)) continue;
    if (value !== undefined && value !== null) out[key] = value;
  }
  return out;
}

function allowedFields(integration: typeof schema.connectIntegration.$inferSelect, auth: ConnectAuth): Set<string> {
  const configured = new Set(
    (integration.publicFields ?? []).filter((f) => ALLOWED.has(f))
  );
  const base = configured.size ? configured : new Set(ALLOWED);
  if (!auth.permissions.has("price.read")) base.delete("precio");
  if (!auth.permissions.has("photo.read")) {
    base.delete("fotoPrincipal");
    base.delete("galeria");
  }
  if (!auth.permissions.has("features.read")) base.delete("caracteristicas");
  if (!auth.permissions.has("availability.read")) base.delete("disponibilidad");
  return base;
}

function isPublishable(
  product: typeof schema.catalogProduct.$inferSelect,
  rules: Record<string, unknown>
): boolean {
  if (product.tipo !== "inmueble") return false;
  if ((product.estado ?? "disponible") === "retirado") return false;
  if ("estados" in rules) {
    const estados = rules.estados;
    if (Array.isArray(estados) && estados.length && !estados.includes(product.estado)) return false;
  }
  if ("tipos" in rules) {
    const tipos = rules.tipos;
    if (Array.isArray(tipos) && tipos.length && !tipos.includes(product.tipo)) return false;
  }
  if ("operaciones" in rules) {
    const operaciones = rules.operaciones;
    if (Array.isArray(operaciones) && operaciones.length) {
      const operations = String(product.caracteristicas?.Operacion ?? "").toLowerCase();
      if (!operaciones.some((o) => typeof o === "string" && operations.includes(o.toLowerCase()))) return false;
    }
  }
  if ("excluidos" in rules) {
    const excluidos = rules.excluidos;
    if (Array.isArray(excluidos) && excluidos.includes(product.id)) return false;
  }
  if ("seleccionados" in rules) {
    const seleccionados = rules.seleccionados;
    if (Array.isArray(seleccionados) && seleccionados.length && !seleccionados.includes(product.id)) return false;
  }
  if (rules.soloDestacadas === true && product.caracteristicas?.Destacada !== "true") return false;
  return true;
}

export type InventoryQuery = {
  limit: number;
  offset: number;
  operation?: string;
  tipo?: string;
  featured?: boolean;
  id?: string;
  order?: "recientes" | "precio_asc" | "precio_desc";
};

/** Construye la representación pública desde la fila real del CRM. */
async function toPublic(
  products: (typeof schema.catalogProduct.$inferSelect)[],
  organizationId: string,
  fields: Set<string>
): Promise<PublicProperty[]> {
  if (products.length === 0) return [];
  const ids = products.map((p) => p.id);
  const [primary, galleries] = await Promise.all([
    primaryImagesByProducts(organizationId, ids),
    galleryByProducts(organizationId, ids),
  ]);
  return products.map((p) => {
    const row: Record<string, unknown> = {
      id: p.id,
      name: p.name,
      descripcion: p.description ?? p.shortDescription ?? p.longDescription ?? null,
      tipo: p.tipo,
      estado: p.estado,
      precio: p.price,
      moneda: p.currency,
      caracteristicas: p.caracteristicas ?? {},
      disponibilidad: p.estado === "disponible",
      destacada: p.caracteristicas?.Destacada === "true",
      fotoPrincipal: primary[p.id]?.url ?? null,
      galeria: (galleries[p.id] ?? []).map((img) => img.url),
    };
    return pick(row, fields) as PublicProperty;
  });
}

export async function getPublicInventory(
  auth: ConnectAuth,
  integration: typeof schema.connectIntegration.$inferSelect,
  query: InventoryQuery
): Promise<{ items: PublicProperty[]; total: number; hasMore: boolean }> {
  const fields = allowedFields(integration, auth);
  const rows = await getDb()
    .select()
    .from(schema.catalogProduct)
    .where(
      scoped(
        schema.catalogProduct.organizationId,
        auth.organizationId,
        eq(schema.catalogProduct.tipo, "inmueble")
      )
    )
    .orderBy(desc(schema.catalogProduct.createdAt))
    .limit(1000);

  let filtered = rows.filter((p) => isPublishable(p, integration.publishRules ?? {}));
  if (query.id) filtered = filtered.filter((p) => p.id === query.id);
  if (query.operation) {
    filtered = filtered.filter((p) =>
      String(p.caracteristicas?.Operacion ?? "").toLowerCase().includes(query.operation!.toLowerCase())
    );
  }
  if (query.tipo) filtered = filtered.filter((p) => p.tipo === query.tipo);
  if (query.featured === true) filtered = filtered.filter((p) => p.caracteristicas?.Destacada === "true");

  if (query.order === "precio_asc") filtered = [...filtered].sort((a, b) => a.price - b.price);
  if (query.order === "precio_desc") filtered = [...filtered].sort((a, b) => b.price - a.price);

  const total = filtered.length;
  const page = filtered.slice(query.offset, query.offset + query.limit);
  const items = await toPublic(page, auth.organizationId, fields);
  return { items, total, hasMore: query.offset + page.length < total };
}

export async function findPublishableProduct(
  auth: ConnectAuth,
  integration: typeof schema.connectIntegration.$inferSelect,
  productId: string
): Promise<PublicProperty | null> {
  const result = await getPublicInventory(auth, integration, { limit: 1, offset: 0, id: productId });
  return result.items[0] ?? null;
}

export async function productExists(
  organizationId: string,
  productId: string
): Promise<boolean> {
  const rows = await getDb()
    .select({ id: schema.catalogProduct.id })
    .from(schema.catalogProduct)
    .where(
      scoped(
        schema.catalogProduct.organizationId,
        organizationId,
        and(eq(schema.catalogProduct.id, productId), eq(schema.catalogProduct.tipo, "inmueble"))
      )
    )
    .limit(1);
  return rows.length > 0;
}
