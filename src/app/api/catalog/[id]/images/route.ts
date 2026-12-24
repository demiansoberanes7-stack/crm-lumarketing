import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import {
  addProductImage,
  listProductImages,
  reorderProductImages,
  setPrimaryProductImage,
} from "@/server/catalog/images";
import { normalizeAltText } from "@/lib/product-images";
import { getEnv } from "@/lib/env";
import { canManageTeam } from "@/lib/auth/team-roles";
import { canEditProduct, getCatalogProduct } from "@/server/catalog/service";

export const dynamic = "force-dynamic";

/**
 * Fotos de un producto.
 *
 * `GET` sirve la tira con su URL pública; `POST` sube (multipart, porque el
 * archivo viene del disco del usuario); `PATCH` reordena y cambia la principal.
 * Borrar tiene su propia ruta (`/api/catalog/images/[imageId]`) porque la id va
 * en la URL y el producto no se repite en el cuerpo.
 */

type _Params = { params: Promise<{ id: string }> };

type Session = { organizationId: string; userId: string; role: string };

/** Ver las fotos sigue a la lista del inventario: lo propio y lo que no tiene asesor. */
async function canSeeProduct(session: Session, id: string) {
  if (canManageTeam(session.role)) return true;
  const product = await getCatalogProduct(session.organizationId, id);
  return Boolean(product && (product.assignedUserId === null || product.assignedUserId === session.userId));
}

/** null = puede cambiar las fotos; si no, la respuesta que lo explica. */
async function editRejection(session: Session, id: string): Promise<Response | null> {
  if (canManageTeam(session.role)) return null;
  const product = await getCatalogProduct(session.organizationId, id);
  if (product && canEditProduct(session, product)) return null;
  return product?.assignedUserId === null
    ? apiError(403, "forbidden", "Esta ficha no está asignada a ti; pide a administración que te la asigne para cambiar sus fotos.")
    : apiError(404, "not_found", "Producto no encontrado.");
}

/** GET — la tira en su orden visible */
export const GET = withPermission("catalog:access", async (session, _req: Request, { params }: _Params) => {
  const { id } = await params;
  if (!await canSeeProduct(session, id)) return apiError(404, "not_found", "Producto no encontrado.");
  return Response.json({ images: await listProductImages(session.organizationId, id) });
});

/** POST — subir una foto (multipart) */
export const POST = withPermission("catalog:access", async (session, req: Request, { params }: _Params) => {
  const { id } = await params;
  const rejection = await editRejection(session, id);
  if (rejection) return rejection;
  const contentType = req.headers.get("content-type") ?? "";
  if (!contentType.includes("multipart/form-data")) {
    return apiError(422, "invalid_type", "Se esperaba multipart/form-data");
  }
  const maxBytes = getEnv().PRODUCT_IMAGE_MAX_BYTES_MB * 1024 * 1024;
  const declaredLength = Number(req.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes + 3 * 1024 * 1024) {
    return apiError(413, "too_large", "La imagen supera el límite configurado");
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    // Cuerpo cortado o mayor de lo que el runtime admite: se dice, no se deja
    // que `withAuth` responda un 500 sin explicación.
    return apiError(422, "invalid_body", "No se pudo leer el archivo subido.");
  }

  const file = form.get("file");
  if (!(file instanceof File)) {
    return apiError(422, "missing_file", "Falta el archivo.");
  }
  const fichaFile = form.get("ficha");
  if (fichaFile !== null && !(fichaFile instanceof File)) {
    return apiError(422, "invalid_ficha_image", "La variante de ficha debe ser un archivo de imagen.");
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const fichaBytes = fichaFile instanceof File ? new Uint8Array(await fichaFile.arrayBuffer()) : undefined;
  const result = await addProductImage({
    organizationId: session.organizationId,
    productId: id,
    userId: session.userId,
    bytes,
    fichaBytes,
    altText: normalizeAltText(form.get("altText") as string | null | undefined),
  });

  if (!result.ok) {
    return apiError(result.code === "not_found" ? 404 : 422, result.code, result.message);
  }
  return Response.json({ ok: true, image: result.image }, { status: 201 });
});

const patchSchema = z
  .object({
    // `.min(1)`: sin esta cota, `{primaryId: ""}` pasaba el filtro de abajo y
    // la ruta respondía 200 habiendo hecho nada.
    primaryId: z.string().min(1).max(255).optional(),
    orderedIds: z.array(z.string().min(1).max(255)).min(1).max(30).optional(),
  })
  .refine((body) => body.primaryId !== undefined || body.orderedIds !== undefined, {
    message: "Nada que actualizar",
  });

/** PATCH — marcar principal y/o reordenar */
export const PATCH = withPermission("catalog:access", async (session, req: Request, { params }: _Params) => {
  const { id } = await params;
  const rejection = await editRejection(session, id);
  if (rejection) return rejection;
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;

  if (body.data.orderedIds) {
    await reorderProductImages(session.organizationId, id, body.data.orderedIds);
  }
  if (body.data.primaryId) {
    const result = await setPrimaryProductImage(session.organizationId, body.data.primaryId, id);
    if (!result.ok) {
      return apiError(404, result.code, "La imagen elegida no es de este producto.");
    }
  }
  return Response.json({ ok: true, images: await listProductImages(session.organizationId, id) });
});
