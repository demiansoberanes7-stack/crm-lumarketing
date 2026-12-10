ALTER TABLE "automation_execution" ALTER COLUMN "conversation_id" DROP NOT NULL;
DROP INDEX IF EXISTS "automation_execution_active_uq";
CREATE UNIQUE INDEX "automation_execution_active_uq" ON "automation_execution" ("organization_id", coalesce("conversation_id", ''), "rule_id") WHERE "status" IN ('queued', 'running');
