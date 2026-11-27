import { apiError, intParam, parseBody, withAuth } from "@/lib/api";
import { normalizarRol } from "@/server/permisos/policy";
import { createParte, listPartes } from "@/server/partes/service";
import { createParteSchema } from "@/server/partes/schema";

export const dynamic = "force-dynamic";

export const GET = withAuth(async (session, req: Request) => {
  const role = normalizarRol(session.role);
  if (!role) return apiError(403, "forbidden", "Rol sin permisos para consultar partes");
  const url = new URL(req.url);
  const limit = intParam(url, "limit", { fallback: 50, min: 1, max: 200 });
  const offset = intParam(url, "offset", { fallback: 0, min: 0 });
  const q = url.searchParams.get("q")?.trim() || undefined;
  const partes = await listPartes(session.organizationId, { limit, offset, q });
  return Response.json({ partes });
});

export const POST = withAuth(async (session, req: Request) => {
  if (normalizarRol(session.role) !== "administrador") {
    return apiError(403, "forbidden", "Solo un administrador puede crear partes");
  }
  const body = await parseBody(req, createParteSchema);
  if (!body.ok) return body.response;
  const result = await createParte({
    organizationId: session.organizationId,
    userId: session.userId,
    data: body.data,
  });
  if (!result.ok) {
    return apiError(
      422,
      result.code,
      "El contacto debe pertenecer a esta organización"
    );
  }
  return Response.json({ parte: result.parte }, { status: 201 });
});
