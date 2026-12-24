import { asc, eq, ilike, isNull, or } from "drizzle-orm";
import { canManageTeam } from "@/lib/auth/team-roles";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { withCombinedBathrooms } from "@/lib/catalog/bathrooms";
import { hasInventoryCode, inventoryCodeFromId } from "@/lib/catalog/code";
import type { INVENTARIO_ESTADOS } from "@/lib/catalog-schema";

type CatalogEstado = (typeof INVENTARIO_ESTADOS)[number];

/** Vender, rentar, retirar o dejar en borrador archiva la ficha del inventario público. */
export function availableForEstado(estado: CatalogEstado): boolean {
  return !(["vendido", "rentado", "retirado", "borrador"] as readonly string[]).includes(estado);
}

/**
 * ¿Puede esta persona editar la ficha y sus fotos? Un asesor, las que tiene
 * asignadas y las que él capturó y siguen sin asesor.
 */
export function canEditProduct(
  session: { role: string; userId: string },
  product: { assignedUserId: string | null; createdBy: string | null }
): boolean {
  return canManageTeam(session.role)
    || product.assignedUserId === session.userId
    || (product.assignedUserId === null && product.createdBy === session.userId);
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
  supplierId?: string | null;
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
  price: number;
  currency?: string;
};

export async function createCatalogProduct(
  input: CreateCatalogProductInput
): Promise<{ id: string }> {
  const id = newId("catalogProduct");
  const characteristics = { ...withCombinedBathrooms(input.caracteristicas ?? {}) };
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
    supplierId: input.supplierId ?? null,
    createdBy: input.actorUserId ?? null,
    price: input.price,
    currency: input.currency ?? "MXN",
  });
  if (input.assignedUserId) await db.insert(schema.catalogAssignmentHistory).values({
    id: newId("catalogAssignmentHistory"),
    organizationId: input.organizationId,
    productId: id,
    previousUserId: null,
    assignedUserId: input.assignedUserId,
    changedBy: input.actorUserId ?? null,
  });
  return { id };
}

export type UpdateCatalogProductInput = {
  organizationId: string;
  actorUserId?: string;
  assignedUserId?: string | null;
  supplierId?: string | null;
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
  if (input.caracteristicas !== undefined) set.caracteristicas = withCombinedBathrooms(input.caracteristicas);
  if (input.shortDescription !== undefined) set.shortDescription = input.shortDescription;
  if (input.websiteUrl !== undefined) set.websiteUrl = input.websiteUrl;
  if (input.stock !== undefined) set.stock = input.stock;
  if (input.commissionRateBps !== undefined) set.commissionRateBps = input.commissionRateBps;
  if (input.assignedUserId !== undefined) {
    set.assignedUserId = input.assignedUserId;
    if (assignmentChanged) set.assignedAt = input.assignedUserId ? new Date() : null;
  }
  if (input.supplierId !== undefined) set.supplierId = input.supplierId;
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
  const product = rows[0];
  return product ? { ...product, caracteristicas: withCombinedBathrooms(product.caracteristicas) } : null;
}

export async function getSupplierName(organizationId: string, supplierId: string | null | undefined) {
  if (!supplierId) return null;
  const rows = await getDb()
    .select({ name: schema.supplier.name, tradeName: schema.supplier.tradeName })
    .from(schema.supplier)
    .where(scoped(schema.supplier.organizationId, organizationId, eq(schema.supplier.id, supplierId)))
    .limit(1);
  const supplier = rows[0];
  return supplier ? supplier.tradeName || supplier.name : null;
}

export async function listCatalogProducts(
  organizationId: string,
  opts?: { query?: string; limit?: number | null; assignedUserId?: string; includeUnassigned?: boolean }
) {
  const search = opts?.query
    ? `%${opts.query.replace(/[\\%_]/g, "\\$&")}%`
    : null;
  const assignment = opts?.assignedUserId
    ? opts.includeUnassigned
      ? or(eq(schema.catalogProduct.assignedUserId, opts.assignedUserId), isNull(schema.catalogProduct.assignedUserId))
      : eq(schema.catalogProduct.assignedUserId, opts.assignedUserId)
    : undefined;
  const query = getDb()
    .select()
    .from(schema.catalogProduct)
    .where(
      scoped(
        schema.catalogProduct.organizationId,
        organizationId,
        search ? ilike(schema.catalogProduct.name, search) : undefined,
        assignment
      )
    )
    .orderBy(asc(schema.catalogProduct.createdAt), asc(schema.catalogProduct.id));
  const rows = await (opts?.limit === null ? query : query.limit(opts?.limit ?? 500));
  return rows.map((row) => ({ ...row, caracteristicas: withCombinedBathrooms(row.caracteristicas) }));
}
