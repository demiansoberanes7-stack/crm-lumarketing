import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { normalizarRol } from "@/server/permisos/policy";
import { updateExpedienteDocumentStatus } from "@/server/expedientes/service";

export const dynamic = "force-dynamic";

export const PATCH = withAuth(async (session, req: Request, ctx: { params: Promise<{ docId: string }> }) => {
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
  const ok = await updateExpedienteDocumentStatus(
    session.organizationId,
    session.userId,
    docId,
    parsed.data.status,
    parsed.data.notes
  );
  if (!ok) return apiError(404, "not_found", "Documento no encontrado");
  return Response.json({ ok: true });
});
