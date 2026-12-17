-- 0138 — Procesamiento asíncrono del outbox: intentos, idempotencia y dead letter.
ALTER TABLE "business_event_outbox"
  ADD COLUMN IF NOT EXISTS "error_class" varchar(20),
  ADD COLUMN IF NOT EXISTS "locked_at" timestamp,
  ADD COLUMN IF NOT EXISTS "locked_until" timestamp,
  ADD COLUMN IF NOT EXISTS "worker_id" varchar(255),
  ADD COLUMN IF NOT EXISTS "last_attempt_at" timestamp,
  ADD COLUMN IF NOT EXISTS "dead_lettered_at" timestamp;

CREATE INDEX IF NOT EXISTS "business_event_outbox_lease_idx"
  ON "business_event_outbox" ("status", "locked_until");

CREATE TABLE IF NOT EXISTS "business_event_outbox_attempt" (
  "id" varchar(255) PRIMARY KEY,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "outbox_id" varchar(255) NOT NULL REFERENCES "business_event_outbox"("id") ON DELETE CASCADE,
  "attempt" integer NOT NULL,
  "status" varchar(20) NOT NULL,
  "error_class" varchar(20),
  "error" text,
  "worker_id" varchar(255),
  "started_at" timestamp NOT NULL DEFAULT now(),
  "finished_at" timestamp
);
CREATE UNIQUE INDEX IF NOT EXISTS "business_event_attempt_uq"
  ON "business_event_outbox_attempt" ("outbox_id", "attempt");
CREATE INDEX IF NOT EXISTS "business_event_attempt_org_idx"
  ON "business_event_outbox_attempt" ("organization_id", "started_at");

CREATE TABLE IF NOT EXISTS "business_event_consumer_cursor" (
  "id" varchar(255) PRIMARY KEY,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "consumer_id" varchar(80) NOT NULL,
  "event_id" varchar(255) NOT NULL,
  "processed_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "business_event_consumer_uq"
  ON "business_event_consumer_cursor" ("organization_id", "consumer_id", "event_id");
CREATE INDEX IF NOT EXISTS "business_event_consumer_org_idx"
  ON "business_event_consumer_cursor" ("organization_id", "consumer_id");

CREATE TABLE IF NOT EXISTS "business_event_outbox_dead_letter" (
  "id" varchar(255) PRIMARY KEY,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "outbox_id" varchar(255) NOT NULL REFERENCES "business_event_outbox"("id") ON DELETE CASCADE,
  "event_id" varchar(255) NOT NULL,
  "type" varchar(80) NOT NULL,
  "version" integer NOT NULL,
  "payload" jsonb NOT NULL,
  "error_class" varchar(20) NOT NULL,
  "error" text NOT NULL,
  "attempts" integer NOT NULL,
  "failed_at" timestamp NOT NULL DEFAULT now(),
  "retried_at" timestamp
);
CREATE UNIQUE INDEX IF NOT EXISTS "business_event_dead_letter_uq"
  ON "business_event_outbox_dead_letter" ("organization_id", "outbox_id");
CREATE INDEX IF NOT EXISTS "business_event_dead_letter_org_idx"
  ON "business_event_outbox_dead_letter" ("organization_id", "failed_at");

-- Reversible:
-- DROP TABLE IF EXISTS "business_event_outbox_dead_letter";
-- DROP TABLE IF EXISTS "business_event_consumer_cursor";
-- DROP TABLE IF EXISTS "business_event_outbox_attempt";
-- DROP INDEX IF EXISTS "business_event_outbox_lease_idx";
-- ALTER TABLE "business_event_outbox"
--   DROP COLUMN IF EXISTS "dead_lettered_at",
--   DROP COLUMN IF EXISTS "last_attempt_at",
--   DROP COLUMN IF EXISTS "worker_id",
--   DROP COLUMN IF EXISTS "locked_until",
--   DROP COLUMN IF EXISTS "locked_at",
--   DROP COLUMN IF EXISTS "error_class";
