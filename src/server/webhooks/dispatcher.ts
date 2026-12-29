/**
 * Outbound Webhook Dispatcher — envía webhooks con HMAC-SHA256 y reintentos.
 *
 * Cada organización puede configurar múltiples webhooks URL con eventos
 * específicos. El dispatcher firma cada payload con HMAC-SHA256 y registra
 * cada intento en la tabla de auditoría.
 */
import { and, eq, inArray, lt, lte, or, isNull, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { decryptSecret } from "@/lib/crypto";
import { recordDiagnostic } from "@/server/diagnostics/logger";
import { recordWebhookEvent } from "@/server/notifications/events";
import { outboundRequest } from "@/server/net/outbound-request";
import { validateWebhookUrl, webhookHostTrusted } from "./url";
import { beat } from "@/server/worker-health";

const MAX_RETRIES = 3;
/** Espera antes del reintento N (el último valor se repite si hay más). */
const RETRY_DELAYS_MS = [15_000, 60_000, 300_000]; // 15s, 1min, 5min
/** Mientras un proceso está entregando, nadie más toma la fila. */
const LEASE_MS = 2 * 60_000;
const POLL_MS = 15_000;
const RETRY_BATCH = 20;
const RETENTION_MS = 30 * 24 * 60 * 60_000;
const PRUNE_EVERY_MS = 24 * 60 * 60_000;

/** Eventos disponibles para webhooks */
export type WebhookEvent =
  | "contact.created"
  | "contact.updated"
  | "lead.created"
  | "lead.stage_changed"
  | "lead.amount_changed"
  | "lead.commission_changed"
  | "lead.priority_changed"
  | "conversation.created"
  | "conversation.updated"
  | "message.inbound"
  | "message.outbound"
  | "message.status"
  | "booking.created"
  | "booking.updated"
  | "waha.session_status"
  | "quote.created"
  | "quote.sent"
  | "quote.accepted"
  | "quote.rejected"
  | "closing.created"
  | "charge.created"
  | "payment.created"
  | "expense.created"
  | "balance.closed"
  | "project.created"
  | "project.stage_changed"
  | "service_order.created"
  | "service_order.status_changed"
  | "email.received"
  | "email.sent"
  /** Publicación o rotación del catálogo de un asesor. */
  | "catalog.published"
  /** Prueba manual desde Ajustes · Webhooks · "Probar envío". */
  | "webhook.test";

/** Firma HMAC-SHA256 */
function signPayload(
  payload: string,
  secret: string
): Promise<string> {
  const encoder = new TextEncoder();
  const keyData = encoder.encode(secret);
  const data = encoder.encode(payload);

  // Usar crypto.subtle para HMAC-SHA256
  return crypto.subtle
    .importKey("raw", keyData, { name: "HMAC", hash: "SHA-256" }, false, [
      "sign",
    ])
    .then((key) => crypto.subtle.sign("HMAC", key, data))
    .then((sig) => {
      const arr = new Uint8Array(sig);
      return Array.from(arr)
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
    });
}

export type DeliveryResult = {
  deliveryId: string;
  ok: boolean;
  status: number | null;
  ms: number;
  attempts: number;
  error: string | null;
};

type WebhookRow = typeof schema.outboundWebhook.$inferSelect;
type DeliveryRow = {
  id: string;
  event: string;
  payload: unknown;
  createdAt: Date;
  /** Intentos ya hechos antes de este. */
  attempts: number;
};

/** Un error de DNS o de red dicho en cristiano; el resto pasa tal cual. */
function describeNetworkError(err: unknown, url: string): string {
  const cause = err instanceof Error ? (err.cause as { code?: string } | undefined) : undefined;
  const code = (err as { code?: string } | null)?.code ?? cause?.code;
  let host = url;
  try {
    host = new URL(url).host;
  } catch {
    // se deja la URL tal cual
  }
  if (code === "ENOTFOUND") return `No existe el servidor ${host}`;
  if (code === "ECONNREFUSED") return `${host} rechazó la conexión`;
  if ((err as { name?: string } | null)?.name === "TimeoutError") return `${host} no respondió en 10 segundos`;
  return err instanceof Error ? err.message : String(err);
}

/**
 * Un intento de entrega sobre una fila que ya existe.
 *
 * Si falla y quedan intentos, la fila se queda `pending` con `next_retry_at`:
 * el reintento lo hace el worker leyendo la base, no un `setTimeout`. Antes los
 * reintentos vivían en memoria y un despliegue a mitad de la espera dejaba la
 * entrega en «pendiente» para siempre.
 */
async function attemptDelivery(
  webhook: WebhookRow,
  delivery: DeliveryRow,
  maxRetries: number
): Promise<DeliveryResult> {
  const db = getDb();
  const startedAt = Date.now();
  const attempts = delivery.attempts + 1;
  let status: number | null = null;
  let error: string;
  let retryable = true;

  try {
    // Anti-SSRF: se revalida en cada intento, el DNS pudo cambiar.
    const url = await validateWebhookUrl(webhook.url).catch((err: unknown) => {
      // Una URL fuera de la política no mejora reintentando; un DNS caído sí.
      retryable = Boolean((err as { code?: string }).code);
      throw err;
    });

    // El `timestamp` es el del evento, no el del intento: así cada reintento
    // manda exactamente el mismo cuerpo y el receptor puede deduplicar.
    const body = JSON.stringify({
      event: delivery.event,
      timestamp: delivery.createdAt.toISOString(),
      organizationId: webhook.organizationId,
      data: delivery.payload,
    });
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "X-Webhook-Event": delivery.event,
      "X-Webhook-Delivery": delivery.id,
    };
    if (webhook.secretCipher && webhook.secretIv && webhook.secretTag) {
      let secret: string;
      try {
        secret = decryptSecret({
          cipher: webhook.secretCipher,
          iv: webhook.secretIv,
          tag: webhook.secretTag,
        });
      } catch {
        // Sin firma NO se manda: el receptor la espera y la rechazaría.
        retryable = false;
        throw new Error("El secreto de firma guardado no se puede leer. Edita el webhook y escríbelo de nuevo.");
      }
      headers["X-Webhook-Signature"] = `sha256=${await signPayload(body, secret)}`;
    }

    // Un 3xx no se sigue y la IP se comprueba al conectar: un destino
    // aparentemente público no puede llevarnos a la red interna.
    const res = await outboundRequest(url, {
      method: "POST",
      headers,
      body,
      trusted: webhookHostTrusted(url),
      timeoutMs: 10_000,
      read: "error",
    });
    status = res.status;
    if (status >= 200 && status < 300) {
      await db
        .update(schema.outboundDelivery)
        .set({
          status: "delivered",
          attempts,
          lastStatusCode: status,
          lastError: null,
          nextRetryAt: null,
          deliveredAt: new Date(),
        })
        .where(eq(schema.outboundDelivery.id, delivery.id));
      return { deliveryId: delivery.id, ok: true, status, ms: Date.now() - startedAt, attempts, error: null };
    }
    const detail = res.body.toString("utf8").trim();
    error = detail ? `HTTP ${status}: ${detail}` : `HTTP ${status}`;
  } catch (err) {
    error = describeNetworkError(err, webhook.url);
  }

  // `error` puede traer el cuerpo de la respuesta remota: se trunca para que
  // una fila no arrastre media página de HTML de un tercero.
  error = error.slice(0, 500);
  const willRetry = retryable && attempts <= maxRetries;
  await db
    .update(schema.outboundDelivery)
    .set({
      status: willRetry ? "pending" : "failed",
      attempts,
      lastStatusCode: status,
      lastError: error,
      nextRetryAt: willRetry
        ? new Date(Date.now() + (RETRY_DELAYS_MS[attempts - 1] ?? RETRY_DELAYS_MS.at(-1)!))
        : null,
    })
    .where(eq(schema.outboundDelivery.id, delivery.id));

  // Solo el fallo definitivo va a Diagnóstico: un tropiezo que se arregla solo
  // al minuto no es algo que el dueño tenga que atender.
  if (!willRetry) {
    await recordDiagnostic({
      organizationId: webhook.organizationId,
      source: "webhook",
      code: "webhook_failed",
      severity: "warning",
      metadata: {
        webhookId: webhook.id,
        event: delivery.event,
        url: webhook.url,
        status,
        attempts,
        deliveryId: delivery.id,
        error,
      },
    });
  }
  return { deliveryId: delivery.id, ok: false, status, ms: Date.now() - startedAt, attempts, error };
}

/**
 * Registra una entrega y hace el primer intento. Los reintentos los continúa
 * `runOutboundRetriesOnce`.
 *
 * `opts.maxRetries = 0` entrega un solo intento: es lo que usa el botón
 * "Probar envío" de Ajustes, donde se espera el veredicto en el acto.
 */
export async function deliverWebhook(
  webhook: WebhookRow,
  event: WebhookEvent,
  payload: Record<string, unknown>,
  opts?: { maxRetries?: number }
): Promise<DeliveryResult> {
  const delivery: DeliveryRow = {
    id: newId("outboundDelivery"),
    event,
    payload,
    createdAt: new Date(),
    attempts: 0,
  };
  const maxRetries = opts?.maxRetries ?? webhook.maxRetries ?? MAX_RETRIES;
  const [stored] = await getDb().insert(schema.outboundDelivery).values({
    ...delivery,
    organizationId: webhook.organizationId,
    webhookId: webhook.id,
    status: "pending",
    // Si el proceso muere antes de terminar este intento, el worker la retoma.
    nextRetryAt: new Date(Date.now() + LEASE_MS),
  }).returning({ payload: schema.outboundDelivery.payload });
  // Se envía lo que quedó guardado: `jsonb` reordena las claves, y mandar el
  // objeto original haría que el reintento no fuera idéntico al primer envío.
  return attemptDelivery(webhook, { ...delivery, payload: stored?.payload ?? payload }, maxRetries);
}

/** Reintenta las entregas vencidas. Devuelve cuántas tomó. */
export async function runOutboundRetriesOnce(now = new Date()): Promise<number> {
  const db = getDb();
  // Tomar = empujar `next_retry_at`: con SKIP LOCKED dos procesos (el viejo y
  // el nuevo durante un despliegue) nunca entregan la misma fila a la vez.
  const claimed = await db
    .update(schema.outboundDelivery)
    .set({ nextRetryAt: new Date(now.getTime() + LEASE_MS) })
    .where(
      inArray(
        schema.outboundDelivery.id,
        db
          .select({ id: schema.outboundDelivery.id })
          .from(schema.outboundDelivery)
          .where(
            and(
              eq(schema.outboundDelivery.status, "pending"),
              or(
                lte(schema.outboundDelivery.nextRetryAt, now),
                // Filas de la versión anterior: pendientes y sin fecha.
                and(
                  isNull(schema.outboundDelivery.nextRetryAt),
                  lt(schema.outboundDelivery.createdAt, new Date(now.getTime() - 10 * 60_000))
                )
              )
            )
          )
          .orderBy(schema.outboundDelivery.nextRetryAt)
          .limit(RETRY_BATCH)
          .for("update", { skipLocked: true })
      )
    )
    .returning();
  if (claimed.length === 0) return 0;

  const webhooks = await db
    .select()
    .from(schema.outboundWebhook)
    .where(inArray(schema.outboundWebhook.id, [...new Set(claimed.map((row) => row.webhookId))]));
  const byId = new Map(webhooks.map((webhook) => [webhook.id, webhook]));

  await Promise.all(
    claimed.map(async (row) => {
      const webhook = byId.get(row.webhookId);
      if (!webhook) return; // borrado mientras tanto: la fila se va en cascada
      if (!webhook.active) {
        await db
          .update(schema.outboundDelivery)
          .set({ status: "failed", nextRetryAt: null, lastError: "El webhook se pausó antes de entregar" })
          .where(eq(schema.outboundDelivery.id, row.id));
        return;
      }
      // La prueba manual nunca se reintenta sola.
      const maxRetries = row.event === "webhook.test" ? 0 : webhook.maxRetries ?? MAX_RETRIES;
      await attemptDelivery(webhook, row, maxRetries).catch((err) => {
        console.error(`[webhook] error reintentando ${row.event} a ${webhook.url}:`, err);
      });
    })
  );
  return claimed.length;
}

const workerState = globalThis as typeof globalThis & {
  __outboundWebhookPoll?: ReturnType<typeof setInterval>;
  __outboundWebhookTick?: boolean;
  __outboundWebhookPrunedAt?: number;
};

/** Arranca los reintentos y la limpieza del historial (30 días). */
export async function startOutboundWebhookWorker(): Promise<void> {
  if (workerState.__outboundWebhookPoll) return;
  const tick = async () => {
    if (workerState.__outboundWebhookTick) return;
    beat("webhooks");
    workerState.__outboundWebhookTick = true;
    try {
      await runOutboundRetriesOnce();
      if (Date.now() - (workerState.__outboundWebhookPrunedAt ?? 0) > PRUNE_EVERY_MS) {
        await getDb()
          .delete(schema.outboundDelivery)
          .where(
            and(
              sql`${schema.outboundDelivery.status} <> 'pending'`,
              lt(schema.outboundDelivery.createdAt, new Date(Date.now() - RETENTION_MS))
            )
          );
        workerState.__outboundWebhookPrunedAt = Date.now();
      }
    } catch (err) {
      console.error("[webhook] el ciclo de reintentos falló:", err instanceof Error ? err.message : err);
    } finally {
      workerState.__outboundWebhookTick = false;
    }
  };
  workerState.__outboundWebhookPoll = setInterval(() => void tick(), POLL_MS);
  workerState.__outboundWebhookPoll.unref?.();
  void tick();
}

/**
 * Publicar un evento a todos los webhooks suscritos de una organización.
 *
 * Esta es la superficie que usan los 14 call sites (contacts, quotes, projects,
 * finances, agenda, inbox…) y es **síncrona a propósito**: nunca devuelve una
 * promesa rechazable. Antes era `async`, los 14 la llamaban sin `await` y
 * cualquier fallo terminaba como unhandledRejection que Next.js traga sin que
 * nadie se entere — la métrica de fallo se veía pero nadie sabía que había
 * fallos. Aquí el error se come, se loguea y se manda a diagnóstico.
 *
 * Usa `dispatchWebhooks` si necesitas esperar el resultado (tests).
 */
export function publishWebhook(
  organizationId: string,
  event: WebhookEvent,
  payload: Record<string, unknown>
): void {
  recordWebhookEvent(organizationId, event, payload);
  void dispatchWebhooks(organizationId, event, payload).catch(async (err) => {
    console.error(`[webhook] error publicando ${event}:`, err);
    await recordDiagnostic({
      organizationId,
      source: "webhook",
      code: "webhook_failed",
      severity: "warning",
      metadata: {
        event,
        error: (err instanceof Error ? err.message : String(err)).slice(0, 500),
      },
    });
  });
}

/** Igual que `publishWebhook`, pero esperable — para pruebas. */
export async function dispatchWebhooks(
  organizationId: string,
  event: WebhookEvent,
  payload: Record<string, unknown>
): Promise<void> {
  const db = getDb();

  // Buscar webhooks activos de la organización que escuchen este evento
  const webhooks = await db
    .select()
    .from(schema.outboundWebhook)
    .where(
      and(
        eq(schema.outboundWebhook.organizationId, organizationId),
        eq(schema.outboundWebhook.active, true)
      )
    );

  await Promise.all(
    webhooks.map((webhook) => {
      const events = webhook.events as string[];
      if (!events.includes(event) && !events.includes("*")) return null;
      // Entrega en background (fire-and-forget) con su propio `.catch`
      return deliverWebhook(webhook, event, payload).catch((err) => {
        console.error(
          `[webhook] error entregando ${event} a ${webhook.url}:`,
          err
        );
      });
    })
  );
}
