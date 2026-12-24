import { createHash, randomUUID } from "node:crypto";
import { and, eq, lt, or, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { safeDiagnosticText } from "@/server/diagnostics/redact";
import { processInboundWebhookEvent } from "@/server/webhooks/inbound-dispatch";
import { schemaIsComplete } from "@/server/schema-state";
import { recordDiagnostic } from "@/server/diagnostics/logger";
import { withDiagnosticCorrelation } from "@/server/diagnostics/context";
import { beat } from "@/server/worker-health";

/** A single provider adapter and tenant-scoped envelope. */
export type InboundWebhookProvider =
  | "meta_whatsapp"
  | "waha"
  | "meta_instagram"
  | "meta_messenger"
  | "zernio_instagram"
  | "zernio_messenger"
  | "zernio_tiktok"
  | "zernio_whatsapp";

export type EnqueueInboundWebhookInput = {
  organizationId: string;
  provider: InboundWebhookProvider;
  /** Stable provider item identity when available; otherwise canonical payload hash. */
  idempotencyKey: string;
  eventType: string;
  /** Raw JSON envelope restricted to this organization. */
  rawBody: string;
};

const POLL_MS = 1_000;
const BATCH_SIZE = 10;
const LEASE_MS = 5 * 60_000;
const HEARTBEAT_MS = 30_000;
const MAX_ATTEMPTS = 8;
const MAX_BACKOFF_MS = 5 * 60_000;
const TERMINAL_RETENTION_MS = 30 * 24 * 60 * 60_000;
/**
 * Los fallidos guardan el único ejemplar de un mensaje que nunca entró a la
 * bandeja: se conservan un año para poder reprocesarlos, no 30 días.
 */
const FAILED_RETENTION_MS = 365 * 24 * 60 * 60_000;
const PRUNE_INTERVAL_MS = 24 * 60 * 60_000;

const INBOUND_SCHEMA_TTL_MS = 60_000;
let inboundSchemaReady: Promise<void> | null = null;
let inboundSchemaCheckedAt = 0;

async function runInboundSchemaDdl(): Promise<void> {
  const db = getDb() as ReturnType<typeof getDb> & {
    execute?: (query: ReturnType<typeof sql>) => Promise<unknown>;
  };
  if (typeof db.execute !== "function") return;

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS inbound_webhook_event (
      id varchar(255) PRIMARY KEY NOT NULL,
      organization_id varchar(255) NOT NULL,
      provider varchar(40) NOT NULL,
      idempotency_key varchar(64) NOT NULL,
      event_type varchar(80) NOT NULL,
      raw_body text,
      status varchar(16) NOT NULL DEFAULT 'pending',
      run_at timestamp NOT NULL DEFAULT now(),
      locked_until timestamp,
      lock_token varchar(255),
      attempts integer NOT NULL DEFAULT 0,
      last_error text,
      received_at timestamp NOT NULL DEFAULT now(),
      processed_at timestamp
    )
  `);
  await db.execute(sql`ALTER TABLE inbound_webhook_event ADD COLUMN IF NOT EXISTS provider varchar(40) NOT NULL DEFAULT 'unknown'`);
  await db.execute(sql`ALTER TABLE inbound_webhook_event ADD COLUMN IF NOT EXISTS idempotency_key varchar(64) NOT NULL DEFAULT ''`);
  await db.execute(sql`ALTER TABLE inbound_webhook_event ADD COLUMN IF NOT EXISTS event_type varchar(80) NOT NULL DEFAULT 'event'`);
  await db.execute(sql`ALTER TABLE inbound_webhook_event ADD COLUMN IF NOT EXISTS raw_body text`);
  await db.execute(sql`ALTER TABLE inbound_webhook_event ADD COLUMN IF NOT EXISTS status varchar(16) NOT NULL DEFAULT 'pending'`);
  await db.execute(sql`ALTER TABLE inbound_webhook_event ADD COLUMN IF NOT EXISTS run_at timestamp NOT NULL DEFAULT now()`);
  await db.execute(sql`ALTER TABLE inbound_webhook_event ADD COLUMN IF NOT EXISTS locked_until timestamp`);
  await db.execute(sql`ALTER TABLE inbound_webhook_event ADD COLUMN IF NOT EXISTS lock_token varchar(255)`);
  await db.execute(sql`ALTER TABLE inbound_webhook_event ADD COLUMN IF NOT EXISTS attempts integer NOT NULL DEFAULT 0`);
  await db.execute(sql`ALTER TABLE inbound_webhook_event ADD COLUMN IF NOT EXISTS last_error text`);
  await db.execute(sql`ALTER TABLE inbound_webhook_event ADD COLUMN IF NOT EXISTS received_at timestamp NOT NULL DEFAULT now()`);
  await db.execute(sql`ALTER TABLE inbound_webhook_event ADD COLUMN IF NOT EXISTS processed_at timestamp`);
  await db.execute(sql`UPDATE inbound_webhook_event SET provider = 'unknown' WHERE provider IS NULL OR btrim(provider) = ''`);
  await db.execute(sql`UPDATE inbound_webhook_event SET idempotency_key = id WHERE idempotency_key IS NULL OR btrim(idempotency_key) = ''`);
  await db.execute(sql`DO $$ BEGIN ALTER TABLE inbound_webhook_event ADD CONSTRAINT inbound_webhook_event_organization_id_organization_id_fk FOREIGN KEY (organization_id) REFERENCES organization(id) ON DELETE CASCADE ON UPDATE NO ACTION; EXCEPTION WHEN duplicate_object OR foreign_key_violation THEN NULL; END $$;`);
  const duplicates = await db.execute(sql`SELECT 1 FROM inbound_webhook_event GROUP BY organization_id, provider, idempotency_key HAVING count(*) > 1 LIMIT 1`);
  if ((duplicates as unknown[]).length === 0) {
    await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS inbound_webhook_event_org_provider_key_uq ON inbound_webhook_event (organization_id, provider, idempotency_key)`);
  } else {
    console.warn("[webhook-queue] hay claves duplicadas; no se creó el índice único de idempotencia");
  }
  await db.execute(sql`CREATE INDEX IF NOT EXISTS inbound_webhook_event_due_idx ON inbound_webhook_event (status, run_at, locked_until)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS inbound_webhook_event_org_received_idx ON inbound_webhook_event (organization_id, received_at)`);
  const invalidStatus = await db.execute(sql`SELECT 1 FROM inbound_webhook_event WHERE status NOT IN ('pending', 'processed', 'failed') LIMIT 1`);
  if ((invalidStatus as unknown[]).length === 0) {
    await db.execute(sql`DO $$ BEGIN ALTER TABLE inbound_webhook_event ADD CONSTRAINT inbound_webhook_event_status_check CHECK (status IN ('pending', 'processed', 'failed')); EXCEPTION WHEN duplicate_object THEN NULL; END $$;`);
  }
}

export async function ensureInboundSchema(): Promise<void> {
  if (schemaIsComplete()) return;
  const fresh = inboundSchemaReady && Date.now() - inboundSchemaCheckedAt < INBOUND_SCHEMA_TTL_MS;
  if (fresh) return inboundSchemaReady!;
  inboundSchemaReady = runInboundSchemaDdl()
    .then(() => { inboundSchemaCheckedAt = Date.now(); })
    .catch((error) => {
      inboundSchemaReady = null;
      throw error;
    });
  return inboundSchemaReady;
}

export type InboundEventRecord = typeof schema.inboundWebhookEvent.$inferSelect;
type InboundEventRow = InboundEventRecord;

const workerState = globalThis as typeof globalThis & {
  __inboundWebhookPoll?: ReturnType<typeof setInterval>;
  __inboundWebhookTick?: boolean;
  __inboundWebhookPausedForTest?: boolean;
  __inboundWebhookPrunedAt?: number;
  /** Llegó un evento mientras el ciclo corría: hay que dar otra vuelta. */
  __inboundWebhookAgain?: boolean;
};

/**
 * Procesa el evento recién guardado sin esperar al siguiente sondeo. El sondeo
 * sigue siendo la garantía: esto solo adelanta el caso normal, y no hace nada
 * si el worker no está corriendo.
 */
function wakeInboundWebhookWorker(): void {
  if (!workerState.__inboundWebhookPoll) return;
  if (workerState.__inboundWebhookTick) {
    workerState.__inboundWebhookAgain = true;
    return;
  }
  setImmediate(() => void runInboundWebhookWorkerOnce());
}

export function inboundWebhookEventKey(
  provider: InboundWebhookProvider,
  organizationId: string,
  stableIdentity: string
): string {
  return createHash("sha256")
    .update(`${provider}\0${organizationId}\0${stableIdentity}`)
    .digest("hex");
}

export function inboundWebhookPayloadKey(
  provider: InboundWebhookProvider,
  organizationId: string,
  rawBody: string
): string {
  return inboundWebhookEventKey(provider, organizationId, rawBody);
}

/**
 * Durable receipt. Returning from this function means the pending row has
 * committed; a duplicate returns only after confirming its tombstone exists.
 */
export async function enqueueInboundWebhook(
  input: EnqueueInboundWebhookInput
): Promise<{ persisted: true; duplicate: boolean }> {
  await ensureInboundSchema();
  const db = getDb();
  const id = newId("inboundWebhookEvent");
  const [inserted] = await db
    .insert(schema.inboundWebhookEvent)
    .values({
      id,
      organizationId: input.organizationId,
      provider: input.provider,
      idempotencyKey: input.idempotencyKey,
      eventType: input.eventType.slice(0, 80),
      rawBody: input.rawBody,
      status: "pending",
      runAt: new Date(),
      lockedUntil: null,
      lockToken: null,
      attempts: 0,
      lastError: null,
      receivedAt: new Date(),
      processedAt: null,
    })
    .onConflictDoNothing({
      target: [
        schema.inboundWebhookEvent.organizationId,
        schema.inboundWebhookEvent.provider,
        schema.inboundWebhookEvent.idempotencyKey,
      ],
    })
    .returning({ id: schema.inboundWebhookEvent.id });
  if (inserted) {
    wakeInboundWebhookWorker();
    return { persisted: true, duplicate: false };
  }

  const [existing] = await db
    .select({ id: schema.inboundWebhookEvent.id })
    .from(schema.inboundWebhookEvent)
    .where(
      scoped(
        schema.inboundWebhookEvent.organizationId,
        input.organizationId,
        eq(schema.inboundWebhookEvent.provider, input.provider),
        eq(schema.inboundWebhookEvent.idempotencyKey, input.idempotencyKey)
      )
    )
    .limit(1);
  if (!existing) {
    // A conflict without its matching row means a transient/other constraint
    // failure; don't ACK an event we cannot prove is durably represented.
    throw new Error("La recepción durable del webhook no quedó confirmada");
  }
  return { persisted: true, duplicate: true };
}

function retryDelay(attempt: number): number {
  return Math.min(1_000 * 2 ** Math.max(0, attempt - 1), MAX_BACKOFF_MS);
}

/** @internal Exposed for deterministic lease/concurrency tests. */
export async function claimInboundWebhookEvent(now: Date): Promise<InboundEventRow | null> {
  const db = getDb();
  // Elegir y reclamar en UNA sentencia: antes eran cuatro viajes a la base
  // (begin, select, update, commit) por cada mensaje que entra.
  const event = schema.inboundWebhookEvent;
  const at = sql.param(now, event.runAt);
  const candidate = sql`(
    select ${event.id} from ${event}
    where ${event.status} = 'pending' and ${event.runAt} <= ${at}
      and (${event.lockedUntil} is null or ${event.lockedUntil} <= ${at})
    order by ${event.runAt}, ${event.receivedAt}
    limit 1 for update skip locked
  )`;
  const [claimed] = await db
    .update(schema.inboundWebhookEvent)
    .set({
      lockToken: randomUUID(),
      lockedUntil: new Date(now.getTime() + LEASE_MS),
      attempts: sql`${schema.inboundWebhookEvent.attempts} + 1`,
    })
    .where(eq(schema.inboundWebhookEvent.id, candidate))
    .returning();
  return claimed ?? null;
}

async function renewLease(event: InboundEventRow): Promise<void> {
  if (!event.lockToken) return;
  await getDb()
    .update(schema.inboundWebhookEvent)
    .set({ lockedUntil: new Date(Date.now() + LEASE_MS) })
    .where(
      scoped(
        schema.inboundWebhookEvent.organizationId,
        event.organizationId,
        and(
          eq(schema.inboundWebhookEvent.id, event.id),
          eq(schema.inboundWebhookEvent.status, "pending"),
          eq(schema.inboundWebhookEvent.lockToken, event.lockToken)
        )
      )
    );
}

async function finishProcessed(event: InboundEventRow): Promise<void> {
  if (!event.lockToken) return;
  await getDb()
    .update(schema.inboundWebhookEvent)
    .set({
      status: "processed",
      rawBody: null,
      processedAt: new Date(),
      lockedUntil: null,
      lockToken: null,
      lastError: null,
    })
    .where(
      scoped(
        schema.inboundWebhookEvent.organizationId,
        event.organizationId,
        and(
          eq(schema.inboundWebhookEvent.id, event.id),
          eq(schema.inboundWebhookEvent.status, "pending"),
          eq(schema.inboundWebhookEvent.lockToken, event.lockToken)
        )
      )
    );
}

async function finishFailed(event: InboundEventRow, error: unknown): Promise<boolean> {
  if (!event.lockToken) return false;
  const now = new Date();
  const lastError = safeDiagnosticText(error instanceof Error ? error.message : String(error), 1000);
  const failed = event.attempts >= MAX_ATTEMPTS;
  await getDb()
    .update(schema.inboundWebhookEvent)
    .set({
      status: failed ? "failed" : "pending",
      runAt: failed ? event.runAt : new Date(now.getTime() + retryDelay(event.attempts)),
      lockedUntil: null,
      lockToken: null,
      lastError,
    })
    .where(
      scoped(
        schema.inboundWebhookEvent.organizationId,
        event.organizationId,
        and(
          eq(schema.inboundWebhookEvent.id, event.id),
          eq(schema.inboundWebhookEvent.status, "pending"),
          eq(schema.inboundWebhookEvent.lockToken, event.lockToken)
        )
      )
    );
  return failed;
}

async function pruneTerminalEvents(now: Date): Promise<void> {
  const db = getDb();
  const processedCutoff = new Date(now.getTime() - TERMINAL_RETENTION_MS);
  const failedCutoff = new Date(now.getTime() - FAILED_RETENTION_MS);
  // This maintenance query only enumerates tenant ids; each delete is scoped.
  const organizations = await db
    .select({ id: schema.organization.id })
    .from(schema.organization);
  for (const organization of organizations) {
    await db
      .delete(schema.inboundWebhookEvent)
      .where(
        scoped(
          schema.inboundWebhookEvent.organizationId,
          organization.id,
          or(
            and(
              eq(schema.inboundWebhookEvent.status, "processed"),
              lt(schema.inboundWebhookEvent.receivedAt, processedCutoff)
            ),
            and(
              eq(schema.inboundWebhookEvent.status, "failed"),
              lt(schema.inboundWebhookEvent.receivedAt, failedCutoff)
            )
          )
        )
      );
  }
}

async function maybePrune(now: Date): Promise<void> {
  const last = workerState.__inboundWebhookPrunedAt ?? 0;
  if (now.getTime() - last < PRUNE_INTERVAL_MS) return;
  // Set before awaiting: concurrent ticks must not run the same tenant sweep.
  workerState.__inboundWebhookPrunedAt = now.getTime();
  try {
    await pruneTerminalEvents(now);
  } catch (error) {
    console.error("[webhook-queue] no se pudo limpiar el histórico terminal:", safeDiagnosticText(String(error)));
    workerState.__inboundWebhookPrunedAt = last;
  }
}

export type InboundWebhookWorkerResult = {
  processed: number;
  retried: number;
  failed: number;
};

export async function runInboundWebhookWorkerOnce(
  now = new Date()
): Promise<InboundWebhookWorkerResult> {
  const result: InboundWebhookWorkerResult = { processed: 0, retried: 0, failed: 0 };
  if (workerState.__inboundWebhookTick || workerState.__inboundWebhookPausedForTest) return result;
  beat("mensajes");
  workerState.__inboundWebhookTick = true;
  try {
    await ensureInboundSchema();
    await maybePrune(now);
    for (let index = 0; index < BATCH_SIZE; index++) {
      const event = await claimInboundWebhookEvent(now);
      if (!event) break;
      const heartbeat = setInterval(() => {
        void renewLease(event).catch((error) => {
          console.error(
            `[webhook-queue] no se pudo renovar lease ${event.id}:`,
            safeDiagnosticText(String(error))
          );
        });
      }, HEARTBEAT_MS);
      heartbeat.unref?.();
      try {
        if (!event.rawBody) throw new Error("El evento pendiente no tiene payload");
        await withDiagnosticCorrelation(
          () => processInboundWebhookEvent(event),
          event.id
        );
        await finishProcessed(event);
        result.processed++;
      } catch (error) {
        const terminal = await finishFailed(event, error);
        await recordDiagnostic({
          organizationId: event.organizationId,
          source: "webhook",
          code: "webhook_failed",
          error,
          correlationId: event.id,
          metadata: {
            inboundWebhookId: event.id,
            provider: event.provider,
            eventType: event.eventType,
            attempts: event.attempts,
          },
        });
        if (terminal) result.failed++;
        else result.retried++;
        console.error(
          `[webhook-queue] evento ${event.id} (org ${event.organizationId}, intento ${event.attempts}) ${terminal ? "fallido" : "reprogramado"}:`,
          safeDiagnosticText(error instanceof Error ? error.message : String(error), 1000)
        );
      } finally {
        clearInterval(heartbeat);
        beat("mensajes");
      }
    }
    return result;
  } catch (error) {
    // Leave any claimed row leased; if this process dies, another worker can
    // recover it when `locked_until` expires. Never turn a poll exception into
    // an unhandled rejection from the interval.
    console.error(
      "[webhook-queue] falló el ciclo del worker:",
      safeDiagnosticText(error instanceof Error ? error.message : String(error), 1000)
    );
    return result;
  } finally {
    workerState.__inboundWebhookTick = false;
    if (workerState.__inboundWebhookAgain) {
      workerState.__inboundWebhookAgain = false;
      wakeInboundWebhookWorker();
    }
  }
}

export function inboundWebhookWorkerReady(): boolean {
  return Boolean(workerState.__inboundWebhookPoll);
}

/** Test-only switch; the only HTTP caller is behind mockGuard(). */
export function setInboundWebhookWorkerPausedForTest(paused: boolean): void {
  workerState.__inboundWebhookPausedForTest = paused;
}

export async function startInboundWebhookWorker(): Promise<void> {
  if (workerState.__inboundWebhookPoll) return;
  // The app instrumentation runs after migrations. Process existing pending
  // receipts immediately, then poll at one-second intervals for low latency.
  void runInboundWebhookWorkerOnce();
  workerState.__inboundWebhookPoll = setInterval(() => {
    void runInboundWebhookWorkerOnce();
  }, POLL_MS);
  workerState.__inboundWebhookPoll.unref?.();
}
