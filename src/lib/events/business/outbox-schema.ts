import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";

let ready: Promise<void> | null = null;

export function ensureBusinessEventOutboxSchema(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      const db = getDb() as ReturnType<typeof getDb> & {
        execute?: (query: ReturnType<typeof sql>) => Promise<unknown>;
      };
      if (typeof db.execute !== "function") return;
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS business_event_outbox (
          id varchar(255) PRIMARY KEY,
          organization_id varchar(255) NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
          event_id varchar(255) NOT NULL,
          type varchar(80) NOT NULL,
          version integer NOT NULL,
          source varchar(20) NOT NULL,
          correlation_id varchar(255),
          occurred_at timestamp NOT NULL,
          aggregate_type varchar(60) NOT NULL,
          aggregate_id varchar(255) NOT NULL,
          payload jsonb NOT NULL,
          status varchar(20) NOT NULL DEFAULT 'pending',
          attempts integer NOT NULL DEFAULT 0,
          last_error text,
          next_attempt_at timestamp,
          published_at timestamp,
          created_at timestamp NOT NULL DEFAULT now()
        )
      `);
      await db.execute(sql`
        CREATE UNIQUE INDEX IF NOT EXISTS business_event_outbox_org_event_uq
          ON business_event_outbox (organization_id, event_id)
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS business_event_outbox_pending_idx
          ON business_event_outbox (organization_id, status, next_attempt_at)
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS business_event_outbox_aggregate_idx
          ON business_event_outbox (organization_id, aggregate_type, aggregate_id)
      `);
      await db.execute(sql`ALTER TABLE business_event_outbox ADD COLUMN IF NOT EXISTS error_class varchar(20)`);
      await db.execute(sql`ALTER TABLE business_event_outbox ADD COLUMN IF NOT EXISTS locked_at timestamp`);
      await db.execute(sql`ALTER TABLE business_event_outbox ADD COLUMN IF NOT EXISTS locked_until timestamp`);
      await db.execute(sql`ALTER TABLE business_event_outbox ADD COLUMN IF NOT EXISTS worker_id varchar(255)`);
      await db.execute(sql`ALTER TABLE business_event_outbox ADD COLUMN IF NOT EXISTS last_attempt_at timestamp`);
      await db.execute(sql`ALTER TABLE business_event_outbox ADD COLUMN IF NOT EXISTS dead_lettered_at timestamp`);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS business_event_outbox_lease_idx
          ON business_event_outbox (status, locked_until)
      `);
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS business_event_outbox_attempt (
          id varchar(255) PRIMARY KEY,
          organization_id varchar(255) NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
          outbox_id varchar(255) NOT NULL REFERENCES business_event_outbox(id) ON DELETE CASCADE,
          attempt integer NOT NULL,
          status varchar(20) NOT NULL,
          error_class varchar(20),
          error text,
          worker_id varchar(255),
          started_at timestamp NOT NULL DEFAULT now(),
          finished_at timestamp
        )
      `);
      await db.execute(sql`
        CREATE UNIQUE INDEX IF NOT EXISTS business_event_attempt_uq
          ON business_event_outbox_attempt (outbox_id, attempt)
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS business_event_attempt_org_idx
          ON business_event_outbox_attempt (organization_id, started_at)
      `);
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS business_event_consumer_cursor (
          id varchar(255) PRIMARY KEY,
          organization_id varchar(255) NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
          consumer_id varchar(80) NOT NULL,
          event_id varchar(255) NOT NULL,
          processed_at timestamp NOT NULL DEFAULT now()
        )
      `);
      await db.execute(sql`
        CREATE UNIQUE INDEX IF NOT EXISTS business_event_consumer_uq
          ON business_event_consumer_cursor (organization_id, consumer_id, event_id)
      `);
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS business_event_outbox_dead_letter (
          id varchar(255) PRIMARY KEY,
          organization_id varchar(255) NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
          outbox_id varchar(255) NOT NULL REFERENCES business_event_outbox(id) ON DELETE CASCADE,
          event_id varchar(255) NOT NULL,
          type varchar(80) NOT NULL,
          version integer NOT NULL,
          payload jsonb NOT NULL,
          error_class varchar(20) NOT NULL,
          error text NOT NULL,
          attempts integer NOT NULL,
          failed_at timestamp NOT NULL DEFAULT now(),
          retried_at timestamp
        )
      `);
      await db.execute(sql`
        CREATE UNIQUE INDEX IF NOT EXISTS business_event_dead_letter_uq
          ON business_event_outbox_dead_letter (organization_id, outbox_id)
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS business_event_dead_letter_org_idx
          ON business_event_outbox_dead_letter (organization_id, failed_at)
      `);
    })().catch((error) => {
      ready = null;
      throw error;
    });
  }
  return ready;
}
