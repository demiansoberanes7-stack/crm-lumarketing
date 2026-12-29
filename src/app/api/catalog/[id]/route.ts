import { z } from "zod";
import { PDF_TEXT_LIMITS, textOverLimit } from "@/lib/pdf-text-limits";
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
  galleryByProducts,
  removeProductImageFilesByPath,
} from "@/server/catalog/images";
import { availableForEstado, canEditProduct, getCatalogProduct, getSupplierName, updateCatalogProduct } from "@/server/catalog/service";
import { canManageTeam } from "@/lib/auth/team-roles";
import { validateProjectMember } from "@/server/projects/members";

export const dynamic = "force-dynamic";

type _Params = { params: Promise<{ id: string }> };

/** GET — obtener producto */
export const GET = withPermission("catalog:access", async (session, _req, { params }) => {
  await ensureCatalogFichaSchema();
  const { id } = await params;
  const product = await getCatalogProduct(session.organizationId, id);
  if (!product || (!canManageTeam(session.role) && product.assignedUserId !== null && product.assignedUserId !== session.userId)) return apiError(404, "not_found", "Producto no encontrado");
  // Con los mismos datos que la lista: la ficha se abre con cualquiera de los dos.
  const images = (await galleryByProducts(session.organizationId, [id]))[id] ?? [];
  const supplierName = await getSupplierName(session.organizationId, product.supplierId);
  return Response.json({ product: { ...product, supplierName, commissionAmountCents: Math.round(product.price * (product.commissionRateBps ?? 0) / 10_000), commissionRateBps: canManageTeam(session.role) ? product.commissionRateBps : null, primaryImage: images[0] ?? null, images } });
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
  supplierId: z.string().min(1).max(255).nullable().optional(),
  price: z.number().int().min(0).optional(),
  currency: z.string().length(3).optional(),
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
  if (body.data.assignedUserId !== undefined) {
    try { await validateProjectMember(session.organizationId, body.data.assignedUserId); }
    catch { return apiError(422, "invalid_member", "El asesor debe pertenecer al equipo."); }
  }
  if (body.data.supplierId) {
    const [supplier] = await getDb().select({ id: schema.supplier.id }).from(schema.supplier)
      .where(scoped(schema.supplier.organizationId, session.organizationId, eq(schema.supplier.id, body.data.supplierId))).limit(1);
    if (!supplier) return apiError(422, "invalid_supplier", "El proveedor no pertenece a este negocio.");
  }
  const current = await getCatalogProduct(session.organizationId, id);
  if (!current || (!canManageTeam(session.role) && current.assignedUserId !== null && current.assignedUserId !== session.userId)) {
    return apiError(404, "not_found", "Producto no encontrado");
  }
  // El estatus de una propiedad sí lo mueve el asesor, aunque sea de «Todos los asesores».
  const advisorStatusChange = !canManageTeam(session.role) && current.tipo === "inmueble"
    && body.data.estado !== undefined && current.estado !== "retirado";
  const onlyStatus = Object.keys(body.data).every((key) => key === "estado");
  if (!canEditProduct(session, current) && !(advisorStatusChange && onlyStatus)) {
    return apiError(403, "forbidden", "Esta ficha no está asignada a ti; solo administración puede editarla.");
  }
  if (!canManageTeam(session.role) && body.data.assignedUserId !== undefined && body.data.assignedUserId !== session.userId) {
    return apiError(403, "forbidden", "Solo administración puede reasignar inventario.");
  }
  if (!canManageTeam(session.role) && body.data.available !== undefined) {
    return apiError(403, "forbidden", "Solo administración puede cambiar la disponibilidad del inventario.");
  }
  if (
    !canManageTeam(session.role) &&
    !advisorStatusChange &&
    body.data.estado !== undefined &&
    ["vendido", "rentado", "retirado", "borrador"].includes(current.estado) &&
    body.data.estado !== current.estado
  ) return apiError(403, "forbidden", "Solo administración puede reactivar una ficha no disponible.");

  const tooLong = textOverLimit([
    { label: "El título", value: body.data.name, max: PDF_TEXT_LIMITS.productName, previous: current.name },
    { label: "La descripción corta", value: body.data.shortDescription, max: PDF_TEXT_LIMITS.productShortDescription, previous: current.shortDescription },
    { label: "La descripción", value: body.data.description, max: PDF_TEXT_LIMITS.productDescription, previous: current.description },
  ]);
  if (tooLong) return apiError(422, "text_too_long", tooLong);

  // Misma fuente que el MCP (actions/catalog): una sola implementación.
  const result = await updateCatalogProduct({
    organizationId: session.organizationId,
    actorUserId: session.userId,
    productId: id,
    ...body.data,
    // Lo que administración ocultó a mano sigue oculto aunque cambie el estatus.
    ...(advisorStatusChange && !current.available && availableForEstado(current.estado as z.infer<typeof productEstadoSchema>) ? { available: false } : {}),
  });
  if (!result.ok) return apiError(404, result.code, result.message);

  return Response.json({ ok: true });
});

/** DELETE — eliminar producto */
export const DELETE = withPermission("catalog:access", async (session, _req, { params }) => {
  if (!canManageTeam(session.role)) return apiError(403, "forbidden", "Solo administración puede eliminar inventario.");
  const { id } = await params;
  const db = getDb();

  // Una oferta es historial comercial: no se queda señalando a una propiedad que ya no existe.
  const offers = await db.$count(schema.propertyOffer, scoped(schema.propertyOffer.organizationId, session.organizationId, eq(schema.propertyOffer.propertyId, id)));
  if (offers > 0) return apiError(409, "has_offers", `Tiene ${offers === 1 ? "una oferta registrada" : `${offers} ofertas registradas`}. Cámbiala a «Retirado» para quitarla de la vista sin perder ese historial.`);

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

  return Response.json({ ok: true });
});
