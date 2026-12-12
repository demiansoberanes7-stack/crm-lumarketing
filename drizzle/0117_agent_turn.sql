CREATE TABLE IF NOT EXISTS "agent_turn" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "conversation_id" varchar(255) NOT NULL REFERENCES "conversation"("id") ON DELETE CASCADE,
  "source_message_id" varchar(255) NOT NULL REFERENCES "message"("id") ON DELETE CASCADE,
  "status" varchar(20) NOT NULL DEFAULT 'queued',
  "run_at" timestamp NOT NULL DEFAULT now(),
  "locked_until" timestamp,
  "attempts" integer NOT NULL DEFAULT 0,
  "last_error" text,
  "completed_at" timestamp,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now(),
  CONSTRAINT "agent_turn_status_check" CHECK ("status" IN ('queued', 'running', 'completed', 'failed', 'cancelled'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "agent_turn_source_uq" ON "agent_turn" ("organization_id", "source_message_id");
CREATE UNIQUE INDEX IF NOT EXISTS "agent_turn_active_uq" ON "agent_turn" ("organization_id", "conversation_id") WHERE "status" IN ('queued', 'running');
CREATE INDEX IF NOT EXISTS "agent_turn_due_idx" ON "agent_turn" ("status", "run_at", "locked_until");
