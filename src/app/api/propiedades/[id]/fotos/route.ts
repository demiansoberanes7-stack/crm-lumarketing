import { apiError, withPermission } from "@/lib/api";
import { PROPERTY_PHOTO_MAX_BYTES } from "@/lib/property-images";
import { normalizarRol } from "@/server/permisos/policy";
import {
  addPropertyPhoto,
  canEditProperty,
  getProperty,
  listPropertyPhotos,
} from "@/server/propiedades/service";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string }> };

export const GET = withPermission("propiedades", "view", async (session, _req: Request, { params }: Context) => {
  const { id } = await params;
  const property = await getProperty(session.organizationId, session, id);
  if (!property) return apiError(404, "not_found", "Propiedad no encontrada");
  return Response.json({ photos: await listPropertyPhotos(session.organizationId, id) });
});

export const POST = withPermission("propiedades", "edit", async (session, req: Request, { params }: Context) => {
  const { id } = await params;
  const role = normalizarRol(session.role);
  if (!role) return apiError(403, "forbidden", "Rol sin permisos para el inventario");
  if (!(await canEditProperty(session.organizationId, session, id))) {
    return role === "asesor"
      ? apiError(404, "not_found", "Propiedad no encontrada")
      : apiError(403, "forbidden", "No tienes permisos para subir fotos");
  }

  if (!(req.headers.get("content-type") ?? "").toLowerCase().includes("multipart/form-data")) {
    return apiError(422, "invalid_type", "Se esperaba multipart/form-data");
  }
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return apiError(422, "invalid_body", "No se pudo leer el archivo subido");
  }
  const file = form.get("file");
  if (!(file instanceof File)) return apiError(422, "missing_file", "Falta el archivo");
  if (file.size > PROPERTY_PHOTO_MAX_BYTES) {
    return apiError(413, "too_large", "La foto no puede superar 10 MiB");
  }
  const altTextField = form.get("altText");
  const result = await addPropertyPhoto({
    organizationId: session.organizationId,
    propertyId: id,
    userId: session.userId,
    bytes: new Uint8Array(await file.arrayBuffer()),
    altText: typeof altTextField === "string" ? altTextField : null,
  });
  if (!result.ok) {
    const status = result.code === "not_found" ? 404 : result.code === "too_large" ? 413 : 422;
    return apiError(status, result.code, result.message);
  }
  return Response.json({ ok: true, photo: result.photo }, { status: 201 });
});
