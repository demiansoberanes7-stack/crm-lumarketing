import { and, desc, eq, gte, inArray } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { getEnv } from "@/lib/env";
import { CONNECT_PRIVATE_FIELDS } from "@/lib/connect/contract";
import { absoluteConnectAssetUrl } from "@/lib/connect/catalog";
import { connectInventoryTypesForRules, matchesConnectPublicationRules } from "@/lib/connect/publication-rules";
import { galleryByProducts, primaryImagesByProducts } from "@/server/catalog/images";
import type { ConnectAuth } from "./auth";

const ALLOWED = new Set([
  "id", "name", "descripcion", "tipo", "estado", "precio", "moneda",
  "caracteristicas", "fotoPrincipal", "galeria", "disponibilidad", "destacada", "available",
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
  // `tipo` is required by WordPress to distinguish products from properties.
  base.add("tipo");
  if (!auth.permissions.has("price.read")) base.delete("precio");
  if (!auth.permissions.has("photo.read")) {
    base.delete("fotoPrincipal");
    base.delete("galeria");
  }
  if (!auth.permissions.has("features.read")) base.delete("caracteristicas");
  if (!auth.permissions.has("availability.read")) base.delete("disponibilidad");
  return base;
}

export type InventoryQuery = {
  limit: number;
  offset: number;
  operation?: string;
  tipo?: string;
  featured?: boolean;
  id?: string;
  updatedAfter?: Date;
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
  const crmBaseUrl = getEnv().APP_BASE_URL;
  return products.map((p) => {
    const row: Record<string, unknown> = {
      id: p.id,
      name: p.name,
      descripcion: p.description ?? p.shortDescription ?? p.longDescription ?? null,
      tipo: p.tipo,
      estado: p.estado,
      available: p.available,
      precio: p.price,
      moneda: p.currency,
      caracteristicas: p.caracteristicas ?? {},
      disponibilidad: p.estado === "disponible",
      destacada: p.caracteristicas?.Destacada === "true",
      fotoPrincipal: primary[p.id]?.url ? absoluteConnectAssetUrl(primary[p.id]!.url, crmBaseUrl) : null,
      galeria: (galleries[p.id] ?? [])
        .map((img) => absoluteConnectAssetUrl(img.url, crmBaseUrl))
        .filter((url): url is string => url !== null),
    };
    return pick(row, fields) as PublicProperty;
  });
}

export async function getPublicInventory(
  auth: ConnectAuth,
  integration: typeof schema.connectIntegration.$inferSelect,
  query: InventoryQuery
): Promise<{ items: PublicProperty[]; total: number; hasMore: boolean; removedIds: string[]; mode: "snapshot" | "incremental" }> {
  const fields = allowedFields(integration, auth);
  const rules = integration.publishRules ?? {};
  const inventoryTypes = connectInventoryTypesForRules(rules);
  const mode = query.updatedAfter ? "incremental" : "snapshot";
  if (inventoryTypes.length === 0) return { items: [], total: 0, hasMore: false, removedIds: [], mode };
  const conditions = [
    ...(mode === "snapshot" ? [inArray(schema.catalogProduct.tipo, inventoryTypes)] : []),
    ...(query.updatedAfter ? [gte(schema.catalogProduct.updatedAt, query.updatedAfter)] : []),
  ];
  const rows = await getDb()
    .select()
    .from(schema.catalogProduct)
    .where(
      scoped(
        schema.catalogProduct.organizationId,
        auth.organizationId,
        and(...conditions)
      )
    )
    .orderBy(desc(schema.catalogProduct.updatedAt), desc(schema.catalogProduct.createdAt))
    .limit(mode === "incremental" ? 5000 : 10_000);

  const eligibleTypes = new Set<string>(inventoryTypes);
  const eligible = rows.filter((p) =>
    eligibleTypes.has(p.tipo) && matchesConnectPublicationRules(p, rules)
  );
  const eligibleIds = new Set(eligible.map((product) => product.id));
  const removedIds = mode === "incremental"
    ? rows.filter((product) => !eligibleIds.has(product.id)).map((product) => product.id)
    : [];
  let filtered = eligible;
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
  return { items, total, hasMore: query.offset + page.length < total, removedIds, mode };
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
