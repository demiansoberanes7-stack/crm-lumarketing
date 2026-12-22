import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { normalizarRol } from "@/server/permisos/policy";
import { updateExpedienteDocumentStatus, validateIdempotencyKey } from "@/server/expedientes/service";

export const dynamic = "force-dynamic";

export const PATCH = withPermission("expedientes", "edit",async (session, req: Request, ctx: { params: Promise<{ docId: string }> }) => {
  if (normalizarRol(session.role) !== "administrador") {
    return apiError(403, "forbidden", "Solo administrador puede aprobar o rechazar documentos");
  }
  const { docId } = await ctx.params;
  const parsed = await parseBody(
    req,
    z.object({
      status: z.enum(["pendiente", "en_revision", "aprobado", "rechazado"]),
      notes: z.string().max(1000).nullable().optional(),
    })
  );
  if (!parsed.ok) return parsed.response;
  const idempotencyKey = validateIdempotencyKey(req.headers.get("Idempotency-Key"));
  if (!idempotencyKey) return apiError(422, "invalid_idempotency_key", "Falta una clave de idempotencia válida");
  const result = await updateExpedienteDocumentStatus(
    session.organizationId,
    session,
    docId,
    parsed.data.status,
    parsed.data.notes,
    idempotencyKey,
  );
  if (!result.ok) return apiError(result.status, result.code, result.message);
  return Response.json({ ok: true, replayed: result.replayed });
});
