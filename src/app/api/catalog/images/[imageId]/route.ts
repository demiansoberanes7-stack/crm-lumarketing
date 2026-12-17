import { apiError, withPermission } from "@/lib/api";
import { deleteProductImage } from "@/server/catalog/images";
import { canManageTeam } from "@/lib/auth/team-roles";
import { getDb, schema } from "@/lib/db";
import { and, eq } from "drizzle-orm";
import { scoped } from "@/lib/db/tenant";
import { notifyConnectCatalogChange } from "@/server/connect/catalog-sync";

export const dynamic = "force-dynamic";

/**
 * Borra una foto: `/api/catalog/images/[imageId]`.
 *
 * La id del archivo manda, no la del producto: desde la tira del modal se
 * borra «esta foto», y el producto ya se sabe por la fila. El `scoped()` del
 * servicio es lo que impide que una id de otro negocio borre nada.
 */
type _Params = { params: Promise<{ imageId: string }> };

export const DELETE = withPermission("catalog:access", async (session, _req: Request, { params }: _Params) => {
  const { imageId } = await params;
  if (!canManageTeam(session.role)) {
    const [image] = await getDb().select({ assignedUserId: schema.catalogProduct.assignedUserId })
      .from(schema.productImage)
      .innerJoin(schema.catalogProduct, and(
        eq(schema.catalogProduct.id, schema.productImage.productId),
        eq(schema.catalogProduct.organizationId, session.organizationId)
      ))
      .where(scoped(schema.productImage.organizationId, session.organizationId, eq(schema.productImage.id, imageId)))
      .limit(1);
    if (!image || image.assignedUserId !== session.userId) {
      return apiError(404, "not_found", "Imagen no encontrada.");
    }
  }
  const result = await deleteProductImage(session.organizationId, imageId);
  if (!result.ok) return apiError(404, result.code, result.message);
  if (result.productId) void notifyConnectCatalogChange(session.organizationId, result.productId, "fotos.cambiadas");
  return Response.json({ ok: true });
});
