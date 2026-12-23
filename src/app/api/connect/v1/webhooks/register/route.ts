import { publicMessage } from "@/lib/public-error";
import { randomBytes } from "node:crypto";
import { decryptSecret } from "@/lib/crypto";
import { z } from "zod";
import { getDb, schema } from "@/lib/db";
import { eq } from "drizzle-orm";
import { scoped } from "@/lib/db/tenant";
import { apiError, parseBody } from "@/lib/api";
import {
  authenticateApiKey,
  encryptSecret,
  normalizeEvents,
  siteMatches,
  checkConnectRateLimit,
} from "@/server/connect/auth";
import { validateWebhookUrl } from "@/server/webhooks/url";
import { deliverConnectEvent } from "@/server/connect/webhooks";

export const dynamic = "force-dynamic";

const schemaBody = z.object({
  url: z.string().url().max(1024),
  events: z.array(z.string()).optional(),
  pluginVersion: z.string().max(40).optional(),
  siteUrl: z.string().max(1024).optional(),
});

/**
 * POST /api/connect/v1/webhooks/register
 *
 * Registro autenticado del receptor de WordPress. El CRM valida el destino
 * (anti-SSRF), genera un secreto de firma nuevo y envía un evento de prueba
 * firmado para comprobar que el sitio controla realmente la URL.
 */
export async function POST(req: Request): Promise<Response> {
  if (!(await checkConnectRateLimit(req))) return apiError(429, "rate_limited", "Demasiados intentos; inténtalo de nuevo en un minuto");
  const auth = await authenticateApiKey(
    req.headers.get("x-api-key"),
    req.headers.get("x-api-secret")
  );
  if (!auth) return apiError(401, "invalid_credentials", "API Key inválida o revocada");
  if (!auth.permissions.has("webhook.receive")) {
    return apiError(403, "forbidden", "La integración no tiene concedido webhook.receive");
  }

  const body = await parseBody(req, schemaBody);
  if (!body.ok) return body.response;

  try {
    await validateWebhookUrl(body.data.url);
  } catch (err) {
    return apiError(422, "invalid_webhook_url", publicMessage(err, "URL no válida"));
  }

  const events = normalizeEvents(body.data.events ?? []);
  const target = await getDb()
    .select()
    .from(schema.connectIntegration)
    .where(
      scoped(
        schema.connectIntegration.organizationId,
        auth.organizationId,
        eq(schema.connectIntegration.id, auth.integrationId)
      )
    )
    .limit(1);
  if (!target[0]) return apiError(404, "not_found", "Integración no encontrada");
  if (!siteMatches(body.data.siteUrl ?? null, target[0].siteUrl)) {
    return apiError(403, "site_mismatch", "La URL del sitio no coincide con la integración registrada.");
  }

  // Si el sitio ya registró esta misma URL, conserva su secreto: la prueba se
  // envía con el secreto que WordPress ya tiene guardado. Generar uno nuevo aquí
  // hacía que la verificación fallara siempre por carrera.
  const sameUrl = target[0].webhookUrl === body.data.url;
  const hasSecret = Boolean(
    target[0].webhookSecretCipher && target[0].webhookSecretIv && target[0].webhookSecretTag
  );
  const secret = sameUrl && hasSecret
    ? decryptSecret({
        cipher: target[0].webhookSecretCipher!,
        iv: target[0].webhookSecretIv!,
        tag: target[0].webhookSecretTag!,
      })
    : `lmw_${randomBytes(32).toString("base64url")}`;
  const enc = sameUrl && hasSecret ? null : encryptSecret(secret);

  await getDb()
    .update(schema.connectIntegration)
    .set({
      webhookUrl: body.data.url,
      ...(enc ? {
        webhookSecretCipher: enc.cipher,
        webhookSecretIv: enc.iv,
        webhookSecretTag: enc.tag,
      } : {}),
      webhookEvents: events,
      updatedAt: new Date(),
    })
    .where(eq(schema.connectIntegration.id, auth.integrationId));

  const updated = (await getDb()
    .select()
    .from(schema.connectIntegration)
    .where(eq(schema.connectIntegration.id, auth.integrationId))
    .limit(1))[0]!;

  const delivery = await deliverConnectEvent(updated, "webhook.prueba", {
    mensaje: "Verificación automática de Lumark Connect",
    integrationId: updated.publicId,
  }, { maxRetries: 0, secret });

  if (!delivery.ok) {
    return Response.json({
      registered: true,
      verified: false,
      error: delivery.error,
      webhookSecret: secret,
    }, { status: 202 });
  }

  return Response.json({
    registered: true,
    verified: true,
    url: body.data.url,
    events,
    statusCode: delivery.status,
    webhookSecret: secret,
  });
}
