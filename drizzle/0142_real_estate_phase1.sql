ALTER TABLE "conversation" ADD COLUMN IF NOT EXISTS "first_inbound_at" timestamp;
ALTER TABLE "conversation" ADD COLUMN IF NOT EXISTS "first_response_at" timestamp;
ALTER TABLE "booking" ADD COLUMN IF NOT EXISTS "visit_outcome" varchar(20);
CREATE INDEX IF NOT EXISTS "conversation_org_first_response_idx"
  ON "conversation" ("organization_id", "first_response_at");
CREATE INDEX IF NOT EXISTS "booking_org_activity_outcome_idx"
  ON "booking" ("organization_id", "activity_type", "visit_outcome", "scheduled_at");
