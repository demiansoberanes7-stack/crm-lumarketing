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

export const dynamic = "force-dynamic";

type _Params = { params: Promise<{ id: string }> };

/** GET — obtener producto */
export const GET = withPermission("catalog:access", async (session, _req, { params }) => {
  await ensureCatalogFichaSchema();
  const { id } = await params;
  const product = await getCatalogProduct(session.organizationId, id);
  if (!product) return apiError(404, "not_found", "Producto no encontrado");
  const images = await primaryImagesByProducts(session.organizationId, [id]);
  return Response.json({ product: { ...product, primaryImage: images[id] ?? null } });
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
});

/** PATCH — actualizar producto */
export const PATCH = withPermission("catalog:access", async (session, req: Request, { params }) => {
  await ensureCatalogFichaSchema();
  const { id } = await params;
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;

  // Misma fuente que el MCP (actions/catalog): una sola implementación.
  const result = await updateCatalogProduct({
    organizationId: session.organizationId,
    productId: id,
    ...body.data,
  });
  if (!result.ok) return apiError(404, result.code, result.message);

  return Response.json({ ok: true });
});

/** DELETE — eliminar producto */
export const DELETE = withPermission("catalog:access", async (session, _req, { params }) => {
  const { id } = await params;
  const db = getDb();

  // El cascade elimina las filas de product_image. Capturamos las rutas antes
  // del commit para que el volumen no quede con archivos huérfanos.
  const imagePaths = await db.transaction(async (tx) => {
    const imageRows = await tx
      .select({ storagePath: schema.productImage.storagePath })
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
    return deleted.length > 0 ? imageRows.map((row) => row.storagePath) : null;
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
