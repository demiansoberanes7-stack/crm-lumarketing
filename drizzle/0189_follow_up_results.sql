-- En qué terminó cada cita y cada tarea, y cuántas veces se reagendó. Solo agrega.
ALTER TABLE "booking" ADD COLUMN IF NOT EXISTS "resolved_at" timestamp;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN IF NOT EXISTS "resolved_by" varchar(255) REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN IF NOT EXISTS "rescheduled_at" timestamp;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN IF NOT EXISTS "reschedule_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "project_task" ADD COLUMN IF NOT EXISTS "outcome" varchar(20);--> statement-breakpoint
ALTER TABLE "project_task" ADD COLUMN IF NOT EXISTS "resolved_at" timestamp;--> statement-breakpoint
ALTER TABLE "project_task" ADD COLUMN IF NOT EXISTS "resolved_by" varchar(255) REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "project_task" ADD COLUMN IF NOT EXISTS "rescheduled_at" timestamp;--> statement-breakpoint
ALTER TABLE "project_task" ADD COLUMN IF NOT EXISTS "reschedule_count" integer DEFAULT 0 NOT NULL;
