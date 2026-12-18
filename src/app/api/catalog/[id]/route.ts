import { z } from "zod";
import { eq } from "drizzle-orm";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import {
  productCaracteristicasSchema,
  productCommissionRateSchema,
  productDescriptionSchema,
  productEstadoSchema,
  productStockSchema,
  productTipoSchema,
  productWebsiteUrlSchema,
} from "@/lib/catalog-schema";
import { ensureCatalogFichaSchema } from "@/server/catalog/ficha-schema";
import {
  primaryImagesByProducts,
  removeProductImageFilesByPath,
} from "@/server/catalog/images";
import { getCatalogProduct, updateCatalogProduct } from "@/server/catalog/service";
import { canManageTeam } from "@/lib/auth/team-roles";
import { validateProjectMember } from "@/server/projects/members";
import { notifyConnectCatalogChange } from "@/server/connect/catalog-sync";

export const dynamic = "force-dynamic";

type _Params = { params: Promise<{ id: string }> };

/** GET — obtener producto */
export const GET = withPermission("catalog:access", async (session, _req, { params }) => {
  await ensureCatalogFichaSchema();
  const { id } = await params;
  const product = await getCatalogProduct(session.organizationId, id);
  if (!product || (!canManageTeam(session.role) && product.assignedUserId !== session.userId)) return apiError(404, "not_found", "Producto no encontrado");
  const images = await primaryImagesByProducts(session.organizationId, [id]);
  return Response.json({ product: { ...product, commissionRateBps: canManageTeam(session.role) ? product.commissionRateBps : null, primaryImage: images[id] ?? null } });
});

const patchSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  tipo: productTipoSchema.optional(),
  estado: productEstadoSchema.optional(),
  available: z.boolean().optional(),
  description: productDescriptionSchema.nullable().optional(),
  caracteristicas: productCaracteristicasSchema.nullable().optional(),
  shortDescription: z.string().max(500).nullable().optional(),
  websiteUrl: productWebsiteUrlSchema.nullable().optional(),
  stock: productStockSchema.optional(),
  commissionRateBps: productCommissionRateSchema.optional(),
  price: z.number().int().min(0).optional(),
  currency: z.string().length(3).optional(),
  zone: z.string().max(255).nullable().optional(),
  surfaceM2: z.number().int().positive().nullable().optional(),
  operation: z.enum(["venta", "renta"]).nullable().optional(),
  assignedUserId: z.string().min(1).max(255).nullable().optional(),
});

/** PATCH — actualizar producto */
export const PATCH = withPermission("catalog:access", async (session, req: Request, { params }) => {
  await ensureCatalogFichaSchema();
  const { id } = await params;
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;
  if (!canManageTeam(session.role) && body.data.commissionRateBps !== undefined) {
    return apiError(403, "forbidden", "Solo administración puede modificar comisiones.");
  }
  if (!canManageTeam(session.role) && body.data.assignedUserId !== undefined) {
    return apiError(403, "forbidden", "Solo administración puede reasignar inventario.");
  }
  if (canManageTeam(session.role) && body.data.assignedUserId !== undefined) {
    try { await validateProjectMember(session.organizationId, body.data.assignedUserId); }
    catch { return apiError(422, "invalid_member", "El asesor debe pertenecer al equipo."); }
  }
  const current = await getCatalogProduct(session.organizationId, id);
  if (!current || (!canManageTeam(session.role) && current.assignedUserId !== session.userId)) {
    return apiError(404, "not_found", "Producto no encontrado");
  }
  if (!canManageTeam(session.role) && body.data.available !== undefined) {
    return apiError(403, "forbidden", "Solo administración puede cambiar la disponibilidad del inventario.");
  }
  if (
    !canManageTeam(session.role) &&
    body.data.estado !== undefined &&
    ["vendido", "rentado", "retirado", "borrador"].includes(current.estado) &&
    body.data.estado !== current.estado
  ) return apiError(403, "forbidden", "Solo administración puede reactivar una ficha no disponible.");

  // Misma fuente que el MCP (actions/catalog): una sola implementación.
  const result = await updateCatalogProduct({
    organizationId: session.organizationId,
    actorUserId: session.userId,
    productId: id,
    ...body.data,
  });
  if (!result.ok) return apiError(404, result.code, result.message);

  return Response.json({ ok: true });
});

/** DELETE — eliminar producto */
export const DELETE = withPermission("catalog:access", async (session, _req, { params }) => {
  if (!canManageTeam(session.role)) return apiError(403, "forbidden", "Solo administración puede eliminar inventario.");
  const { id } = await params;
  const db = getDb();

  // El cascade elimina las filas de product_image. Capturamos las rutas antes
  // del commit para que el volumen no quede con archivos huérfanos.
  const imagePaths = await db.transaction(async (tx) => {
    const imageRows = await tx
      .select({ storagePath: schema.productImage.storagePath, fichaStoragePath: schema.productImage.fichaStoragePath })
      .from(schema.productImage)
      .where(
        scoped(
          schema.productImage.organizationId,
          session.organizationId,
          eq(schema.productImage.productId, id)
        )
      );
    const deleted = await tx
      .delete(schema.catalogProduct)
      .where(
        scoped(
          schema.catalogProduct.organizationId,
          session.organizationId,
          eq(schema.catalogProduct.id, id)
        )
      )
      .returning({ id: schema.catalogProduct.id });
    return deleted.length > 0
      ? imageRows.flatMap((row) => [row.storagePath, row.fichaStoragePath].filter((path): path is string => Boolean(path)))
      : null;
  });

  if (imagePaths === null) {
    return apiError(404, "not_found", "Producto no encontrado");
  }
  if (imagePaths.length > 0) {
    await removeProductImageFilesByPath(
      session.organizationId,
      imagePaths
    );
  }

  void notifyConnectCatalogChange(session.organizationId, id, "propiedad.eliminada");

  return Response.json({ ok: true });
});
