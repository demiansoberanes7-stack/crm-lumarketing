ALTER TABLE "project_task"
  ADD COLUMN IF NOT EXISTS "step_key" varchar(100);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "project_task_project_step_idx" ON "project_task" ("project_id","step_key");
