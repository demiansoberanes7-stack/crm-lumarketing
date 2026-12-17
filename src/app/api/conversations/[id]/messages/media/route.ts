import { apiError } from "@/lib/api";
import { getConversation } from "@/modules/conversations/public";
import { SendError, sendMediaMessage } from "@/modules/conversations/public";
import { MediaValidationError } from "@/server/whatsapp/media";
import { authorizeResource, authorizationScope } from "@/lib/auth/resource-access";
import { withBusinessContext } from "@/lib/tenant/request-context";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const SEND_ERROR_STATUS: Record<SendError["code"], number> = {
  sandbox_violation: 403,
  not_connected: 409,
  reconnect_required: 409,
  window_closed: 409,
  meta_error: 422,
  meta_unavailable: 503,
  upload_failed: 502,
};

/**
 * 008 — Envía un adjunto de archivo por la conversación (multipart):
 * `file` (binario, requerido) + `caption` (opcional). La validación de tipo y
 * tamaño ocurre ANTES de tocar Graph (413/415 con el límite en el mensaje).
 */
export const POST = withBusinessContext("conversations:access", async (tenant, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const readScope = authorizationScope(tenant, "conversations:read");
  const conv = await getConversation(tenant.organizationId, id, { userId: tenant.userId, admin: readScope.mode === "all" });
  if (!conv) return apiError(404, "not_found", "Conversación no encontrada");
  const writeAccess = authorizeResource(tenant, {
    permission: "conversations:write",
    resource: {
      organizationId: tenant.organizationId,
      assignedUserId: conv.contact?.assignedUserId ?? null,
      createdBy: conv.contact?.createdBy ?? null,
    },
  });
  if (!writeAccess.allowed) return apiError(404, "not_found", "Conversación no encontrada");

  const declaredLength = Number(req.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > 100 * 1024 * 1024 + 512 * 1024) {
    return apiError(413, "too_large", "El archivo supera el límite de 100 MB");
  }

  const form = await req.formData().catch(() => null);
  if (!form) {
    return apiError(400, "invalid", "Se esperaba multipart/form-data");
  }
  const file = form.get("file");
  if (!(file instanceof File)) {
    return apiError(422, "invalid", "Falta el archivo (campo `file`)");
  }
  const captionRaw = form.get("caption");
  const caption =
    typeof captionRaw === "string" && captionRaw.trim()
      ? captionRaw.trim().slice(0, 1024)
      : undefined;

  const data = Buffer.from(await file.arrayBuffer());

  try {
    const result = await sendMediaMessage({
      conversationId: id,
      organizationId: tenant.organizationId,
      file: {
        data,
        mimeType: file.type || "application/octet-stream",
        fileName: file.name || undefined,
      },
      caption,
      // Adjunto enviado por el operador desde la bandeja.
      humanAgentTagAllowed: true,
    });
    return Response.json({ messageId: result.messageId }, { status: 201 });
  } catch (err) {
    if (err instanceof MediaValidationError) {
      return apiError(
        err.code === "too_large" ? 413 : 415,
        err.code,
        err.message
      );
    }
    if (err instanceof SendError) {
      return apiError(SEND_ERROR_STATUS[err.code], err.code, err.message);
    }
    throw err;
  }
});
