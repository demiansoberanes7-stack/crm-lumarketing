import { apiError, parseBody, withAuth } from "@/lib/api";
import { normalizarRol } from "@/server/permisos/policy";
import { getParte, patchParte } from "@/server/partes/service";
import { patchParteSchema } from "@/server/partes/schema";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const GET = withAuth(async (session, _req: Request, { params }: Context) => {
  const role = normalizarRol(session.role);
  if (!role) return apiError(403, "forbidden", "Rol sin permisos para consultar partes");
  const { id } = await params;
  const parte = await getParte(session.organizationId, id);
  if (!parte) return apiError(404, "not_found", "Parte no encontrada");
  return Response.json({ parte });
});

export const PATCH = withAuth(async (session, req: Request, { params }: Context) => {
  if (normalizarRol(session.role) !== "administrador") {
    return apiError(403, "forbidden", "Solo un administrador puede editar partes");
  }
  const { id } = await params;
  const body = await parseBody(req, patchParteSchema);
  if (!body.ok) return body.response;
  const result = await patchParte({
    organizationId: session.organizationId,
    parteId: id,
    data: body.data,
  });
  if (!result.ok) {
    return apiError(
      result.code === "not_found" ? 404 : 422,
      result.code,
      result.code === "not_found"
        ? "Parte no encontrada"
        : "El contacto debe pertenecer a esta organización"
    );
  }
  return Response.json({ parte: result.parte });
});
