ALTER TABLE "project_task"
  ADD COLUMN IF NOT EXISTS "start_at" timestamp,
  ADD COLUMN IF NOT EXISTS "end_at" timestamp;
