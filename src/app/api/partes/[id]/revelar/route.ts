import { apiError, parseBody, withAuth } from "@/lib/api";
import { normalizarRol } from "@/server/permisos/policy";
import { revealParte } from "@/server/partes/service";
import { revealParteSchema } from "@/server/partes/schema";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const POST = withAuth(async (session, req: Request, { params }: Context) => {
  if (normalizarRol(session.role) !== "administrador") {
    return apiError(403, "forbidden", "Solo un administrador puede revelar datos fiscales");
  }
  const { id } = await params;
  const body = await parseBody(req, revealParteSchema);
  if (!body.ok) return body.response;
  const result = await revealParte({
    organizationId: session.organizationId,
    actorUserId: session.userId,
    parteId: id,
    fields: body.data.fields,
    reason: body.data.reason,
  });
  if (!result.ok) return apiError(404, "not_found", "Parte no encontrada");
  return Response.json({
    rfc: result.rfc ?? null,
    curp: result.curp ?? null,
  });
});
