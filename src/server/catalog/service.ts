import { asc, eq, ilike } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { hasInventoryCode, inventoryCodeFromId } from "@/lib/catalog/code";
import type { INVENTARIO_ESTADOS } from "@/lib/catalog-schema";
import { notifyConnectCatalogChange } from "@/server/connect/catalog-sync";

type CatalogEstado = (typeof INVENTARIO_ESTADOS)[number];

/** Vender, rentar, retirar o dejar en borrador archiva la ficha del inventario público. */
export function availableForEstado(estado: CatalogEstado): boolean {
  return !(["vendido", "rentado", "retirado", "borrador"] as readonly string[]).includes(estado);
}

/**
 * Catálogo — única fuente de verdad, compartida por la API interna del CRM y
 * por el MCP. Las rutas de /api/catalog delegan aquí para que crear o
 * actualizar un producto sea idéntico venga de la UI o de ChatGPT.
 */

export type CreateCatalogProductInput = {
  organizationId: string;
  actorUserId?: string;
  assignedUserId?: string | null;
  name: string;
  tipo?: "producto" | "inmueble";
  estado?: CatalogEstado;
  available?: boolean;
  description?: string | null;
  caracteristicas?: Record<string, string> | null;
  shortDescription?: string | null;
  websiteUrl?: string | null;
  stock?: number | null;
  commissionRateBps?: number;
  zone?: string | null;
  surfaceM2?: number | null;
  operation?: string | null;
  price: number;
  currency?: string;
};

export async function createCatalogProduct(
  input: CreateCatalogProductInput
): Promise<{ id: string }> {
  const id = newId("catalogProduct");
  const characteristics = { ...(input.caracteristicas ?? {}) };
  if (!hasInventoryCode(characteristics)) characteristics["Código"] = inventoryCodeFromId(id);
  const estado = input.estado ?? "disponible";
  const db = getDb();
  await db.insert(schema.catalogProduct).values({
    id,
    organizationId: input.organizationId,
    name: input.name,
    tipo: input.tipo ?? "producto",
    estado,
    available: availableForEstado(estado) && (input.available ?? true),
    description: input.description ?? null,
    caracteristicas: Object.keys(characteristics).length ? characteristics : null,
    shortDescription: input.shortDescription ?? null,
    websiteUrl: input.websiteUrl ?? null,
    stock: input.stock ?? null,
    commissionRateBps: input.commissionRateBps ?? 0,
    assignedUserId: input.assignedUserId ?? null,
    assignedAt: input.assignedUserId ? new Date() : null,
    createdBy: input.actorUserId ?? null,
    price: input.price,
    currency: input.currency ?? "MXN",
    zone: input.zone ?? null,
    surfaceM2: input.surfaceM2 ?? null,
    operation: input.operation ?? null,
  });
  if (input.assignedUserId) await db.insert(schema.catalogAssignmentHistory).values({
    id: newId("catalogAssignmentHistory"),
    organizationId: input.organizationId,
    productId: id,
    previousUserId: null,
    assignedUserId: input.assignedUserId,
    changedBy: input.actorUserId ?? null,
  });
  void notifyConnectCatalogChange(input.organizationId, id, "propiedad.creada");
  return { id };
}

export type UpdateCatalogProductInput = {
  organizationId: string;
  actorUserId?: string;
  assignedUserId?: string | null;
  productId: string;
  name?: string;
  tipo?: "producto" | "inmueble";
  estado?: CatalogEstado;
  available?: boolean;
  description?: string | null;
  caracteristicas?: Record<string, string> | null;
  shortDescription?: string | null;
  websiteUrl?: string | null;
  stock?: number | null;
  commissionRateBps?: number;
  zone?: string | null;
  surfaceM2?: number | null;
  operation?: string | null;
  price?: number;
  currency?: string;
};

export type UpdateCatalogProductResult =
  | { ok: true }
  | { ok: false; code: "not_found"; message: string };

export async function updateCatalogProduct(
  input: UpdateCatalogProductInput
): Promise<UpdateCatalogProductResult> {
  const [current] = input.assignedUserId === undefined ? [] : await getDb()
    .select({ assignedUserId: schema.catalogProduct.assignedUserId })
    .from(schema.catalogProduct)
    .where(scoped(schema.catalogProduct.organizationId, input.organizationId, eq(schema.catalogProduct.id, input.productId)))
    .limit(1);
  const assignmentChanged = input.assignedUserId !== undefined && input.assignedUserId !== current?.assignedUserId;
  const set: Record<string, unknown> = { updatedAt: new Date() };
  if (input.name !== undefined) set.name = input.name;
  if (input.tipo !== undefined) set.tipo = input.tipo;
  if (input.estado !== undefined) {
    set.estado = input.estado;
    set.available = availableForEstado(input.estado) && (input.available ?? true);
  } else if (input.available !== undefined) {
    const [current] = await getDb().select({ estado: schema.catalogProduct.estado })
      .from(schema.catalogProduct)
      .where(scoped(
        schema.catalogProduct.organizationId,
        input.organizationId,
        eq(schema.catalogProduct.id, input.productId)
      ))
      .limit(1);
    set.available = current ? availableForEstado(current.estado as CatalogEstado) && input.available : input.available;
  }
  if (input.description !== undefined) set.description = input.description;
  if (input.caracteristicas !== undefined) set.caracteristicas = input.caracteristicas;
  if (input.shortDescription !== undefined) set.shortDescription = input.shortDescription;
  if (input.websiteUrl !== undefined) set.websiteUrl = input.websiteUrl;
  if (input.stock !== undefined) set.stock = input.stock;
  if (input.commissionRateBps !== undefined) set.commissionRateBps = input.commissionRateBps;
  if (input.zone !== undefined) set.zone = input.zone;
  if (input.surfaceM2 !== undefined) set.surfaceM2 = input.surfaceM2;
  if (input.operation !== undefined) set.operation = input.operation;
  if (input.assignedUserId !== undefined) {
    set.assignedUserId = input.assignedUserId;
    if (assignmentChanged) set.assignedAt = input.assignedUserId ? new Date() : null;
  }
  if (input.price !== undefined) set.price = input.price;
  if (input.currency !== undefined) set.currency = input.currency;

  const updated = await getDb()
    .update(schema.catalogProduct)
    .set(set)
    .where(
      scoped(
        schema.catalogProduct.organizationId,
        input.organizationId,
        eq(schema.catalogProduct.id, input.productId)
      )
    )
    .returning({ id: schema.catalogProduct.id });

  if (updated.length === 0) {
    return { ok: false, code: "not_found", message: "Producto no encontrado" };
  }
  if (assignmentChanged) await getDb().insert(schema.catalogAssignmentHistory).values({
    id: newId("catalogAssignmentHistory"),
    organizationId: input.organizationId,
    productId: input.productId,
    previousUserId: current?.assignedUserId ?? null,
    assignedUserId: input.assignedUserId ?? null,
    changedBy: input.actorUserId ?? null,
  });
  void notifyConnectCatalogChange(input.organizationId, input.productId, "propiedad.actualizada");
  return { ok: true };
}

export async function getCatalogProduct(organizationId: string, productId: string) {
  const rows = await getDb()
    .select()
    .from(schema.catalogProduct)
    .where(
      scoped(
        schema.catalogProduct.organizationId,
        organizationId,
        eq(schema.catalogProduct.id, productId)
      )
    )
    .limit(1);
  return rows[0] ?? null;
}

export async function listCatalogProducts(
  organizationId: string,
  opts?: { query?: string; limit?: number; assignedUserId?: string }
) {
  const search = opts?.query
    ? `%${opts.query.replace(/[\\%_]/g, "\\$&")}%`
    : null;
  return getDb()
    .select()
    .from(schema.catalogProduct)
    .where(
      scoped(
        schema.catalogProduct.organizationId,
        organizationId,
        search ? ilike(schema.catalogProduct.name, search) : undefined,
        opts?.assignedUserId ? eq(schema.catalogProduct.assignedUserId, opts.assignedUserId) : undefined
      )
    )
    .orderBy(asc(schema.catalogProduct.createdAt), asc(schema.catalogProduct.id))
    .limit(opts?.limit ?? 500);
}
