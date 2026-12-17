-- 0137 — Outbox transaccional de eventos empresariales.
CREATE TABLE IF NOT EXISTS "business_event_outbox" (
  "id" varchar(255) PRIMARY KEY,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "event_id" varchar(255) NOT NULL,
  "type" varchar(80) NOT NULL,
  "version" integer NOT NULL,
  "source" varchar(20) NOT NULL,
  "correlation_id" varchar(255),
  "occurred_at" timestamp NOT NULL,
  "aggregate_type" varchar(60) NOT NULL,
  "aggregate_id" varchar(255) NOT NULL,
  "payload" jsonb NOT NULL,
  "status" varchar(20) NOT NULL DEFAULT 'pending',
  "attempts" integer NOT NULL DEFAULT 0,
  "last_error" text,
  "next_attempt_at" timestamp,
  "published_at" timestamp,
  "created_at" timestamp NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "business_event_outbox_org_event_uq"
  ON "business_event_outbox" ("organization_id", "event_id");
CREATE INDEX IF NOT EXISTS "business_event_outbox_pending_idx"
  ON "business_event_outbox" ("organization_id", "status", "next_attempt_at");
CREATE INDEX IF NOT EXISTS "business_event_outbox_aggregate_idx"
  ON "business_event_outbox" ("organization_id", "aggregate_type", "aggregate_id");

-- Reversible:
-- DROP INDEX IF EXISTS "business_event_outbox_aggregate_idx";
-- DROP INDEX IF EXISTS "business_event_outbox_pending_idx";
-- DROP INDEX IF EXISTS "business_event_outbox_org_event_uq";
-- DROP TABLE IF EXISTS "business_event_outbox";
