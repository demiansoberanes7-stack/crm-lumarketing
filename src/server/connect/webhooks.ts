import { and, eq, lte } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { encryptSecret } from "@/lib/crypto";
import {
  CONNECT_MAX_RETRIES,
  CONNECT_RETRY_DELAYS_MS,
  CONNECT_WEBHOOK_HEADERS,
  type ConnectEvent,
} from "@/lib/connect/contract";
import { signWebhook } from "@/server/connect/auth";
import { resolveWebhookAddress } from "@/server/webhooks/url";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";

export type ConnectDelivery = {
  ok: boolean;
  status: number | null;
  attempts: number;
  ms: number;
  error: string | null;
};

async function postPinnedWebhook(url: string, headers: Record<string, string>, body: string): Promise<number> {
  const target = new URL(url);
  const resolved = await resolveWebhookAddress(target);
  // Equivalent to redirect: "manual": this low-level request never follows a 3xx.
  const request = target.protocol === "https:" ? httpsRequest : httpRequest;
  return new Promise<number>((resolve, reject) => {
    const req = request({
      hostname: resolved.address,
      port: target.port || undefined,
      path: `${target.pathname}${target.search}`,
      method: "POST",
      headers: { ...headers, Host: target.host },
      ...(target.protocol === "https:" ? { servername: target.hostname } : {}),
      timeout: 10_000,
    }, (res) => {
      res.resume();
      res.once("end", () => resolve(res.statusCode ?? 0));
    });
    req.once("error", reject);
    req.once("timeout", () => req.destroy(new Error("Webhook timeout")));
    req.end(body);
  });
}

/** Encola un evento entrante de WordPress; dedup por (integración, deliveryId). */
export async function enqueueInbound(
  integrationId: string,
  event: ConnectEvent,
  deliveryId: string,
  payload: Record<string, unknown>
): Promise<{ duplicate: boolean; eventId: string }> {
  const db = getDb();
  const org = await db
    .select({ organizationId: schema.connectIntegration.organizationId })
    .from(schema.connectIntegration)
    .where(eq(schema.connectIntegration.id, integrationId))
    .limit(1);
  if (!org[0]) throw new Error("Integración no encontrada");

  const id = newId("connectEvent");
  const inserted = await db
    .insert(schema.connectEvent)
    .values({
      id,
      organizationId: org[0].organizationId,
      integrationId,
      eventType: event,
      idempotencyKey: deliveryId,
      payload,
      status: "entregado",
      attempts: 1,
      deliveredAt: new Date(),
    })
    .onConflictDoNothing({ target: [schema.connectEvent.integrationId, schema.connectEvent.idempotencyKey] })
    .returning({ id: schema.connectEvent.id });
  return { duplicate: inserted.length === 0, eventId: inserted[0]?.id ?? id };
}

/** Entrega un evento saliente con HMAC, reintentos y registro de auditoría. */
export async function deliverConnectEvent(
  integration: typeof schema.connectIntegration.$inferSelect,
  event: ConnectEvent,
  payload: Record<string, unknown>,
  opts?: { maxRetries?: number; secret?: string }
): Promise<ConnectDelivery> {
  const db = getDb();
  const started = Date.now();
  const maxRetries = opts?.maxRetries ?? CONNECT_MAX_RETRIES;
  const secret = opts?.secret ?? null;
  const deliveryId = newId("connectEvent");
  const body = JSON.stringify({
    integrationId: integration.publicId,
    event,
    timestamp: new Date().toISOString(),
    deliveryId,
    data: payload,
  });

  await db.insert(schema.connectEvent).values({
    id: deliveryId,
    organizationId: integration.organizationId,
    integrationId: integration.id,
    eventType: event,
    idempotencyKey: deliveryId,
    payload,
    status: "pendiente",
  });

  if (!integration.webhookUrl) {
    await db.update(schema.connectEvent).set({ status: "fallido", lastError: "Sin URL de webhook" }).where(eq(schema.connectEvent.id, deliveryId));
    return { ok: false, status: null, attempts: 0, ms: Date.now() - started, error: "Sin URL de webhook" };
  }

  let lastStatus: number | null = null;
  let lastError: string | null = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        [CONNECT_WEBHOOK_HEADERS.event]: event,
        [CONNECT_WEBHOOK_HEADERS.delivery]: deliveryId,
        [CONNECT_WEBHOOK_HEADERS.timestamp]: String(Math.floor(Date.now() / 1000)),
      };
      if (secret) headers[CONNECT_WEBHOOK_HEADERS.signature] = signWebhook(secret, body, headers[CONNECT_WEBHOOK_HEADERS.timestamp]!);
      lastStatus = await postPinnedWebhook(integration.webhookUrl, headers, body);
      if (lastStatus >= 200 && lastStatus < 300) {
        await db.update(schema.connectEvent).set({
          status: "entregado",
          attempts: attempt + 1,
          lastStatusCode: res.status,
          deliveredAt: new Date(),
        }).where(eq(schema.connectEvent.id, deliveryId));
        return { ok: true, status: res.status, attempts: attempt + 1, ms: Date.now() - started, error: null };
      }
      lastError = `HTTP ${res.status}`;
    } catch (err) {
      lastError = String(err).slice(0, 200);
    }
    if (attempt < maxRetries) {
      await new Promise((r) => setTimeout(r, CONNECT_RETRY_DELAYS_MS[attempt] ?? 5000));
    }
  }
  const nextRetryAt = maxRetries > 0 ? new Date(Date.now() + 300_000) : null;
  await db.update(schema.connectEvent).set({
    status: "pendiente",
    attempts: maxRetries + 1,
    lastStatusCode: lastStatus,
    lastError,
    nextRetryAt,
  }).where(eq(schema.connectEvent.id, deliveryId));
  return { ok: false, status: lastStatus, attempts: maxRetries + 1, ms: Date.now() - started, error: lastError };
}

/** Recupera eventos fallidos para un reintento manual o del job periódico. */
export async function retryFailedEvents(organizationId: string, limit = 20) {
  const db = getDb();
  const rows = await db
    .select()
    .from(schema.connectEvent)
    .where(
      and(
        eq(schema.connectEvent.organizationId, organizationId),
        eq(schema.connectEvent.status, "pendiente"),
        lte(schema.connectEvent.nextRetryAt, new Date())
      )
    )
    .limit(limit);
  const results: ConnectDelivery[] = [];
  for (const row of rows) {
    const integration = await db
      .select()
      .from(schema.connectIntegration)
      .where(eq(schema.connectIntegration.id, row.integrationId))
      .limit(1);
    if (!integration[0]) continue;
    results.push(await deliverConnectEvent(integration[0], row.eventType as ConnectEvent, row.payload));
  }
  return results;
}

export function encryptWebhookSecret(value: string) {
  return encryptSecret(value);
}
