import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { apiError } from "@/lib/api";
import { withHttpObservation } from "@/server/observability/metrics";
import { decryptSecret } from "@/lib/crypto";
import { hashSecret, verifyWebhookSignature } from "@/server/connect/auth";
import { CONNECT_EVENTS, type ConnectEvent } from "@/lib/connect/contract";
import { enqueueInbound } from "@/server/connect/webhooks";

export const dynamic = "force-dynamic";

/**
 * POST /api/connect/v1/webhooks/[id]
 *
 * El receptor se autentica con el API Key de la integración (para impedir
 * llamadas cruzadas entre sitios) y valida además la firma HMAC del cuerpo.
 * Los eventos se deduplican por `X-Lumark-Delivery`.
 */
export const POST = withHttpObservation(async function POST(
  req: Request,
  ctx: { params: Promise<{ id: string }> }
): Promise<Response> {
  const { id } = await ctx.params;
  const apiKey = req.headers.get("x-api-key");
  if (!apiKey) return apiError(401, "missing_key", "Falta X-API-Key");

  const keys = await getDb()
    .select()
    .from(schema.connectApiKey)
    .where(eq(schema.connectApiKey.keyHash, hashSecret(apiKey)))
    .limit(1);
  const key = keys[0];
  if (!key || key.integrationId !== id || key.revokedAt) {
    return apiError(401, "invalid_key", "Credencial no válida para esta integración");
  }

  const rows = await getDb()
    .select()
    .from(schema.connectIntegration)
    .where(
      scoped(
        schema.connectIntegration.organizationId,
        key.organizationId,
        eq(schema.connectIntegration.id, id)
      )
    )
    .limit(1);
  const integration = rows[0];
  if (!integration || integration.status !== "activa") {
    return apiError(401, "inactive_integration", "Integración inactiva");
  }
  if (!key.permissions.includes("webhook.receive") || !integration.permissions.includes("webhook.receive")) {
    return apiError(403, "forbidden", "Permiso webhook.receive no concedido");
  }
  if (!integration.webhookSecretCipher || !integration.webhookSecretIv || !integration.webhookSecretTag) {
    return apiError(422, "missing_secret", "Integración sin secreto de firma");
  }

  const secret = decryptSecret({
    cipher: integration.webhookSecretCipher,
    iv: integration.webhookSecretIv,
    tag: integration.webhookSecretTag,
  });
  const raw = await req.text();
  const timestamp = req.headers.get("x-lumark-timestamp") ?? "";
  const signature = req.headers.get("x-lumark-signature") ?? "";
  if (!verifyWebhookSignature(secret, raw, timestamp, signature)) {
    return apiError(401, "invalid_signature", "Firma inválida o expirada");
  }

  const event = req.headers.get("x-lumark-event") ?? "";
  const deliveryId = req.headers.get("x-lumark-delivery") ?? "";
  if (!(CONNECT_EVENTS as readonly string[]).includes(event)) {
    return apiError(422, "unknown_event", "Evento no reconocido");
  }
  if (!deliveryId || deliveryId.length > 128) return apiError(422, "missing_delivery_id", "Falta X-Lumark-Delivery");

  const payload = JSON.parse(raw) as Record<string, unknown>;
  const result = await enqueueInbound(id, event as ConnectEvent, deliveryId, payload);
  return Response.json(
    { ok: true, duplicate: result.duplicate, deliveryId },
    { status: result.duplicate ? 200 : 202 }
  );
});

/** GET /api/connect/v1/webhooks/[id] — estado de entregas (solo con sesión de CRM). */
export const GET = withHttpObservation(async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await ctx.params;
  const { requireSession } = await import("@/lib/auth/session");
  const session = await requireSession().catch(() => null);
  if (!session) return apiError(401, "unauthorized", "No autenticado");
  const rows = await getDb()
    .select({ status: schema.connectEvent.status, count: schema.connectEvent.id })
    .from(schema.connectEvent)
    .where(
      scoped(
        schema.connectEvent.organizationId,
        session.organizationId,
        eq(schema.connectEvent.integrationId, id)
      )
    );
  const summary = { pendientes: 0, entregados: 0, fallidos: 0 };
  for (const row of rows) {
    if (row.status === "entregado") summary.entregados += 1;
    else if (row.status === "fallido") summary.fallidos += 1;
    else summary.pendientes += 1;
  }
  return Response.json({ events: summary });
});
