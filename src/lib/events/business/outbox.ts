import { and, asc, eq, isNull, lte, or } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { publishBusinessEvent, validateBusinessEvent } from "./bus";
import type { BusinessEvent } from "./catalog";
import { ensureBusinessEventOutboxSchema } from "./outbox-schema";

export type OutboxAggregate = { type: string; id: string };
export type OutboxInsertValues = typeof schema.businessEventOutbox.$inferInsert;
export type OutboxRow = typeof schema.businessEventOutbox.$inferSelect;
export type OutboxObservation = {
  queueMs: number;
  executionMs: number;
  outcome: "success" | "failed";
};

export function retryDelayMs(attempts: number): number {
  return Math.min(1000 * 2 ** Math.max(0, attempts - 1), 60_000);
}

export function toOutboxValues(
  event: BusinessEvent,
  aggregate: OutboxAggregate
): OutboxInsertValues {
  return {
    id: newId("businessEventOutbox"),
    organizationId: event.organizationId,
    eventId: event.eventId,
    type: event.type,
    version: event.version,
    source: event.source,
    correlationId: event.correlationId,
    occurredAt: new Date(event.occurredAt),
    aggregateType: aggregate.type,
    aggregateId: aggregate.id,
    payload: event.payload as Record<string, unknown>,
    status: "pending",
    attempts: 0,
  };
}

export async function claimPendingOutboxEvents(limit = 50): Promise<OutboxRow[]> {
  await ensureBusinessEventOutboxSchema();
  return getDb()
    .select()
    .from(schema.businessEventOutbox)
    .where(
      and(
        or(
          eq(schema.businessEventOutbox.status, "pending"),
          eq(schema.businessEventOutbox.status, "failed")
        ),
        or(
          isNull(schema.businessEventOutbox.nextAttemptAt),
          lte(schema.businessEventOutbox.nextAttemptAt, new Date())
        )
      )
    )
    .orderBy(asc(schema.businessEventOutbox.createdAt))
    .limit(limit);
}

export async function markOutboxPublished(id: string): Promise<void> {
  await getDb()
    .update(schema.businessEventOutbox)
    .set({
      status: "published",
      publishedAt: new Date(),
      lastError: null,
      nextAttemptAt: null,
    })
    .where(eq(schema.businessEventOutbox.id, id));
}

export async function markOutboxFailed(
  id: string,
  error: unknown,
  attempts: number
): Promise<void> {
  const message = error instanceof Error ? error.message : String(error);
  await getDb()
    .update(schema.businessEventOutbox)
    .set({
      status: "failed",
      attempts,
      lastError: message.slice(0, 1000),
      nextAttemptAt: new Date(Date.now() + retryDelayMs(attempts)),
    })
    .where(eq(schema.businessEventOutbox.id, id));
}

export async function publishPendingOutboxEvents(
  limit = 50,
  observe?: (observation: OutboxObservation) => void
): Promise<{
  published: number;
  failed: number;
}> {
  const rows = await claimPendingOutboxEvents(limit);
  let published = 0;
  let failed = 0;
  for (const row of rows) {
    const startedAt = Date.now();
    const notify = (outcome: OutboxObservation["outcome"]) => {
      try {
        observe?.({
          queueMs: Math.max(0, startedAt - row.createdAt.getTime()),
          executionMs: Math.max(0, Date.now() - startedAt),
          outcome,
        });
      } catch {
        // Observability is best-effort; it must never affect delivery.
      }
    };
    try {
      const event = validateBusinessEvent({
        eventId: row.eventId,
        type: row.type,
        version: row.version,
        organizationId: row.organizationId,
        occurredAt: row.occurredAt.toISOString(),
        source: row.source,
        correlationId: row.correlationId,
        payload: row.payload,
      });
      publishBusinessEvent(event);
      await markOutboxPublished(row.id);
      published++;
      notify("success");
    } catch (error) {
      await markOutboxFailed(row.id, error, row.attempts + 1);
      failed++;
      notify("failed");
    }
  }
  return { published, failed };
}
