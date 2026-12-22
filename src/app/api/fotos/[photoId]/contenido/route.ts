import { apiError, withPermission } from "@/lib/api";
import {
  getProperty,
  getPropertyPhotoPropertyId,
  readPropertyPhoto,
} from "@/server/propiedades/service";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ photoId: string }> };

export const GET = withPermission("propiedades", "view", async (session, _req: Request, { params }: Context) => {
  const { photoId } = await params;
  const propertyId = await getPropertyPhotoPropertyId(session.organizationId, photoId);
  if (!propertyId) return apiError(404, "not_found", "Foto no encontrada");

  // Comprobar la política actual del inmueble antes de leer y devolver bytes.
  const property = await getProperty(session.organizationId, session, propertyId);
  if (!property) return apiError(404, "not_found", "Foto no encontrada");
  const result = await readPropertyPhoto(session.organizationId, photoId);
  if (!result.ok) return apiError(404, "not_found", "Foto no encontrada");

  const extension = result.mimeType === "image/png" ? "png" : "jpg";
  return new Response(new Uint8Array(result.bytes), {
    headers: {
      "content-type": result.mimeType,
      "content-length": String(result.bytes.length),
      "content-disposition": `inline; filename="property-photo-${photoId}.${extension}"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      "cross-origin-resource-policy": "same-origin",
    },
  });
});
