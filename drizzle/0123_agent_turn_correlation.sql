ALTER TABLE "agent_turn"
  ADD COLUMN IF NOT EXISTS "correlation_id" varchar(255);

CREATE INDEX IF NOT EXISTS "agent_turn_org_correlation_idx"
  ON "agent_turn" ("organization_id", "correlation_id");
