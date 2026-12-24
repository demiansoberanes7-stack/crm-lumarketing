import { eq } from "drizzle-orm";
import { apiError, withAuth } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { isTranscriptionEnabled } from "@/lib/env";
import { findReadableAsset } from "@/server/inbox/media-access";
import { retryVoiceTranscription } from "@/server/voice/queue";

export const dynamic = "force-dynamic";

/** Vuelve a transcribir una nota de voz que falló o quedó con dudas. */
export const POST = withAuth(async (session, _req: Request, ctx: { params: Promise<{ assetId: string }> }) => {
  const { assetId } = await ctx.params;
  const asset = await findReadableAsset(session, assetId);
  if (!asset || asset.kind !== "audio") return apiError(404, "not_found", "Nota de voz no encontrada");
  if (!isTranscriptionEnabled()) {
    return apiError(409, "disabled", "La transcripción de notas de voz está apagada");
  }
  const [message] = await getDb()
    .select({ id: schema.message.id, conversationId: schema.message.conversationId })
    .from(schema.message)
    .where(scoped(
      schema.message.organizationId,
      session.organizationId,
      eq(schema.message.mediaAssetId, assetId),
      eq(schema.message.direction, "in")
    ))
    .limit(1);
  if (!message) return apiError(404, "not_found", "Nota de voz no encontrada");

  const queued = await retryVoiceTranscription({
    organizationId: session.organizationId,
    conversationId: message.conversationId,
    messageId: message.id,
    assetId,
  });
  return queued
    ? Response.json({ ok: true }, { status: 202 })
    : apiError(409, "not_retryable", "Esta nota ya se transcribió o se está transcribiendo");
});
