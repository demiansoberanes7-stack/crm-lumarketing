import { apiError, withAuth } from "@/lib/api";
import { puede } from "@/server/permisos/policy";
import { endPropertyAssignment } from "@/server/propiedades/service";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string; userId: string }> };

export const DELETE = withAuth(async (session, req: Request, { params }: Context) => {
  if (!puede(session, "asignar", "propiedad")) {
    return apiError(403, "forbidden", "Solo un administrador puede retirar asesores");
  }
  const { id, userId } = await params;
  const reason = new URL(req.url).searchParams.get("reason")?.trim() || null;
  if (reason && reason.length > 500) {
    return apiError(422, "invalid_reason", "El motivo no puede exceder 500 caracteres");
  }
  const ended = await endPropertyAssignment({
    organizationId: session.organizationId,
    propertyId: id,
    advisorUserId: userId,
    endedByUserId: session.userId,
    reason,
  });
  if (!ended) return apiError(404, "not_found", "Asignación activa no encontrada");
  return Response.json({ ok: true });
});
