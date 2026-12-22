import { apiError, withPermission } from "@/lib/api";
import { normalizarRol } from "@/server/permisos/policy";
import {
  canEditProperty,
  deletePropertyPhoto,
  getPropertyPhotoPropertyId,
} from "@/server/propiedades/service";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ photoId: string }> };

export const DELETE = withPermission("propiedades", "edit", async (session, _req: Request, { params }: Context) => {
  const { photoId } = await params;
  const propertyId = await getPropertyPhotoPropertyId(session.organizationId, photoId);
  if (!propertyId) return apiError(404, "not_found", "Foto no encontrada");
  const role = normalizarRol(session.role);
  if (!role) return apiError(403, "forbidden", "Rol sin permisos para el inventario");
  if (!(await canEditProperty(session.organizationId, session, propertyId))) {
    return role === "asesor"
      ? apiError(404, "not_found", "Foto no encontrada")
      : apiError(403, "forbidden", "No tienes permisos para borrar fotos");
  }
  const deleted = await deletePropertyPhoto(session.organizationId, photoId);
  if (!deleted) return apiError(404, "not_found", "Foto no encontrada");
  return Response.json({ ok: true });
});
