import { apiError, parseBody, withPermission } from "@/lib/api";
import { normalizarRol } from "@/server/permisos/policy";
import { patchPropertyListing } from "@/server/propiedades/service";
import { patchPropertyListingSchema } from "@/server/propiedades/schema";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/** Edición comercial de una publicación existente, sin alterar su operación. */
export const PATCH = withPermission("propiedades", "edit",async (session, req: Request, { params }: Context) => {
  if (normalizarRol(session.role) !== "administrador") {
    return apiError(403, "forbidden", "Solo un administrador puede editar publicaciones");
  }
  const { id } = await params;
  const body = await parseBody(req, patchPropertyListingSchema);
  if (!body.ok) return body.response;
  const result = await patchPropertyListing(session.organizationId, id, body.data);
  if (!result.ok) {
    return result.code === "not_found"
      ? apiError(404, "not_found", "Publicación no encontrada")
      : apiError(409, "state_conflict", "La publicación cambió; vuelve a cargarla");
  }
  return Response.json({ ok: true });
});
