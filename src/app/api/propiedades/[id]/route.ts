import { apiError, parseBody, withPermission } from "@/lib/api";
import { normalizarRol } from "@/server/permisos/policy";
import {
  canEditProperty,
  getProperty,
  patchProperty,
} from "@/server/propiedades/service";
import { patchPropertySchema } from "@/server/propiedades/schema";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const GET = withPermission("propiedades", "view", async (session, _req: Request, { params }: Context) => {
  if (!normalizarRol(session.role)) {
    return apiError(403, "forbidden", "Rol sin permisos para el inventario");
  }
  const { id } = await params;
  const property = await getProperty(session.organizationId, session, id);
  if (!property) return apiError(404, "not_found", "Propiedad no encontrada");
  return Response.json({ property });
});

export const PATCH = withPermission("propiedades", "edit", async (session, req: Request, { params }: Context) => {
  const { id } = await params;
  const role = normalizarRol(session.role);
  if (!role) return apiError(403, "forbidden", "Rol sin permisos para el inventario");
  if (!(await canEditProperty(session.organizationId, session, id))) {
    // Un inmueble no asignado y uno de otro tenant se ocultan de la misma forma.
    return role === "asesor"
      ? apiError(404, "not_found", "Propiedad no encontrada")
      : apiError(403, "forbidden", "No tienes permisos para editar propiedades");
  }
  const body = await parseBody(req, patchPropertySchema);
  if (!body.ok) return body.response;
  try {
    const updated = await patchProperty(session.organizationId, id, body.data.property);
    if (!updated) return apiError(404, "not_found", "Propiedad no encontrada");
    return Response.json({ ok: true });
  } catch (error) {
    const code =
      typeof error === "object" && error !== null && "code" in error
        ? String(error.code)
        : "";
    if (code === "23505") {
      return apiError(409, "property_code_conflict", "Ya existe una propiedad con esa clave");
    }
    throw error;
  }
});
