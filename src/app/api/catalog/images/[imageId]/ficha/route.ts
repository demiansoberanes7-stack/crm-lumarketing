import { and, eq } from "drizzle-orm";
import { apiError, withPermission } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { canEditProduct } from "@/server/catalog/service";
import { replaceFichaVariant } from "@/server/catalog/images";

export const dynamic = "force-dynamic";
type Params = { params: Promise<{ imageId: string }> };

export const POST = withPermission("catalog:access", async (session, req: Request, ctx: Params) => {
  const { imageId } = await ctx.params;
  const [image] = await getDb().select({ assignedUserId: schema.catalogProduct.assignedUserId, createdBy: schema.catalogProduct.createdBy })
    .from(schema.productImage)
    .innerJoin(schema.catalogProduct, and(
      eq(schema.catalogProduct.id, schema.productImage.productId),
      eq(schema.catalogProduct.organizationId, session.organizationId)
    ))
    .where(scoped(schema.productImage.organizationId, session.organizationId, eq(schema.productImage.id, imageId)))
    .limit(1);
  if (!image || !canEditProduct(session, image)) {
    return apiError(404, "not_found", "Imagen no encontrada.");
  }
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > 4 * 1024 * 1024) return apiError(413, "too_large", "La versión de ficha supera 3 MB.");
  const form = await req.formData().catch(() => null);
  if (!form) return apiError(422, "invalid_body", "Se esperaba multipart/form-data.");
  const file = form.get("ficha");
  if (!(file instanceof File)) return apiError(422, "missing_file", "Falta la imagen recortada para ficha.");
  if (file.size > 3 * 1024 * 1024) return apiError(413, "too_large", "La versión de ficha supera 3 MB.");
  const result = await replaceFichaVariant({
    organizationId: session.organizationId,
    imageId,
    bytes: new Uint8Array(await file.arrayBuffer()),
  });
  if (!result.ok) return apiError(result.code === "not_found" ? 404 : 422, result.code, result.message);
  return Response.json({ ok: true });
});
