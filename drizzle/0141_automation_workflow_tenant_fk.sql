-- 0141 — Garantiza que una versión y su workflow pertenezcan al mismo tenant.
CREATE UNIQUE INDEX IF NOT EXISTS "automation_workflow_org_id_uq"
  ON "automation_workflow" ("organization_id", "id");

ALTER TABLE "automation_workflow_version"
  DROP CONSTRAINT IF EXISTS "automation_workflow_version_workflow_id_fkey";

ALTER TABLE "automation_workflow_version"
  ADD CONSTRAINT "automation_workflow_version_tenant_fk"
  FOREIGN KEY ("organization_id", "workflow_id")
  REFERENCES "automation_workflow" ("organization_id", "id") ON DELETE CASCADE;

-- Reversible:
-- ALTER TABLE "automation_workflow_version"
--   DROP CONSTRAINT IF EXISTS "automation_workflow_version_tenant_fk";
-- ALTER TABLE "automation_workflow_version"
--   ADD CONSTRAINT "automation_workflow_version_workflow_id_fkey"
--   FOREIGN KEY ("workflow_id") REFERENCES "automation_workflow" ("id") ON DELETE CASCADE;
-- DROP INDEX IF EXISTS "automation_workflow_org_id_uq";
