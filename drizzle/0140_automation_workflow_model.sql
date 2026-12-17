-- 0140 — Workflows de automatización tenant-scoped con borrador y versiones publicadas.
CREATE TABLE IF NOT EXISTS "automation_workflow" (
  "id" varchar(255) PRIMARY KEY,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "workflow_key" varchar(80) NOT NULL,
  "name" varchar(120) NOT NULL,
  "state" varchar(20) NOT NULL DEFAULT 'draft',
  "draft_version" integer,
  "published_version" integer,
  "created_by" varchar(255) REFERENCES "user"("id") ON DELETE SET NULL,
  "updated_by" varchar(255) REFERENCES "user"("id") ON DELETE SET NULL,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now(),
  CONSTRAINT "automation_workflow_state_check"
    CHECK ("state" IN ('draft', 'active', 'paused', 'archived')),
  CONSTRAINT "automation_workflow_draft_version_check"
    CHECK ("draft_version" IS NULL OR "draft_version" > 0),
  CONSTRAINT "automation_workflow_published_version_check"
    CHECK ("published_version" IS NULL OR "published_version" > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS "automation_workflow_org_key_uq"
  ON "automation_workflow" ("organization_id", "workflow_key");
CREATE INDEX IF NOT EXISTS "automation_workflow_org_state_idx"
  ON "automation_workflow" ("organization_id", "state", "updated_at");

CREATE TABLE IF NOT EXISTS "automation_workflow_version" (
  "id" varchar(255) PRIMARY KEY,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "workflow_id" varchar(255) NOT NULL REFERENCES "automation_workflow"("id") ON DELETE CASCADE,
  "version" integer NOT NULL,
  "state" varchar(20) NOT NULL,
  "definition" jsonb NOT NULL,
  "definition_sha256" varchar(64) NOT NULL,
  "created_by" varchar(255) REFERENCES "user"("id") ON DELETE SET NULL,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "published_at" timestamp,
  CONSTRAINT "automation_workflow_version_positive_check" CHECK ("version" > 0),
  CONSTRAINT "automation_workflow_version_state_check"
    CHECK ("state" IN ('draft', 'published', 'superseded'))
);

CREATE UNIQUE INDEX IF NOT EXISTS "automation_workflow_version_org_flow_version_uq"
  ON "automation_workflow_version" ("organization_id", "workflow_id", "version");
CREATE UNIQUE INDEX IF NOT EXISTS "automation_workflow_version_single_draft_uq"
  ON "automation_workflow_version" ("organization_id", "workflow_id")
  WHERE "state" = 'draft';
CREATE INDEX IF NOT EXISTS "automation_workflow_version_org_state_idx"
  ON "automation_workflow_version" ("organization_id", "state", "created_at");

-- Reversible:
-- DROP TABLE IF EXISTS "automation_workflow_version";
-- DROP TABLE IF EXISTS "automation_workflow";
