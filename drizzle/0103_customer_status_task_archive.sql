-- 0103 — Estado operativo del cliente y archivado persistente de tareas.
ALTER TABLE "contact" ADD COLUMN IF NOT EXISTS "customer_status" varchar(20);
--> statement-breakpoint
UPDATE "contact" SET "customer_status" = 'activo'
WHERE "customer_since" IS NOT NULL AND "customer_status" IS NULL;
--> statement-breakpoint
ALTER TABLE "project_task" ADD COLUMN IF NOT EXISTS "archived_at" timestamp;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "project_task_org_archived_idx"
  ON "project_task" ("organization_id", "archived_at");
