-- 0100 — Pipeline inmobiliario: claves estables en etapas y respaldo de filas legacy.
ALTER TABLE "pipeline_stage" ADD COLUMN IF NOT EXISTS "pipeline_key" varchar(30) NOT NULL DEFAULT 'general';
--> statement-breakpoint
ALTER TABLE "pipeline_stage" ADD COLUMN IF NOT EXISTS "stage_key" varchar(50) NOT NULL DEFAULT '';
--> statement-breakpoint
UPDATE "pipeline_stage"
SET "stage_key" = CASE
  WHEN "stage_key" <> '' THEN "stage_key"
  ELSE 'legacy_' || substr(md5("id"), 1, 12)
END;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "pipeline_stage_org_pipeline_stage_uq"
  ON "pipeline_stage" ("organization_id", "pipeline_key", "stage_key");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "pipeline_stage_org_pipeline_pos_idx"
  ON "pipeline_stage" ("organization_id", "pipeline_key", "position");
