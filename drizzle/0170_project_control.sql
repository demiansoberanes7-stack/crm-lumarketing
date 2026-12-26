-- Subtareas, dependencias, horas, presupuesto, entregas y encuesta. Solo agrega.
CREATE TABLE IF NOT EXISTS "project_subtask" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
  "task_id" varchar(255) NOT NULL REFERENCES "project_task"("id") ON DELETE cascade,
  "title" varchar(255) NOT NULL,
  "done" boolean DEFAULT false NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "project_subtask_task_idx" ON "project_subtask" ("task_id");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "project_task_dependency" (
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
  "task_id" varchar(255) NOT NULL REFERENCES "project_task"("id") ON DELETE cascade,
  "depends_on_id" varchar(255) NOT NULL REFERENCES "project_task"("id") ON DELETE cascade,
  PRIMARY KEY ("task_id","depends_on_id")
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "project_task_dependency_on_idx" ON "project_task_dependency" ("depends_on_id");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "project_time_entry" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
  "project_id" varchar(255) NOT NULL REFERENCES "project"("id") ON DELETE cascade,
  "task_id" varchar(255) REFERENCES "project_task"("id") ON DELETE set null,
  "user_id" varchar(255) NOT NULL,
  "started_at" timestamp NOT NULL,
  "ended_at" timestamp,
  "minutes" integer DEFAULT 0 NOT NULL,
  "note" varchar(255),
  "created_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "project_time_entry_project_idx" ON "project_time_entry" ("project_id","started_at" DESC);--> statement-breakpoint
-- Una persona no puede llevar dos cronómetros a la vez.
CREATE UNIQUE INDEX IF NOT EXISTS "project_time_entry_running_uq" ON "project_time_entry" ("organization_id","user_id") WHERE "ended_at" IS NULL;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "project_budget" (
  "project_id" varchar(255) PRIMARY KEY NOT NULL REFERENCES "project"("id") ON DELETE cascade,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
  "amount_cents" bigint,
  "minutes" integer,
  "hourly_cost_cents" bigint,
  "updated_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "project_delivery" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
  "project_id" varchar(255) NOT NULL REFERENCES "project"("id") ON DELETE cascade,
  "title" varchar(255) NOT NULL,
  "note" text,
  "link" varchar(1024),
  "status" varchar(20) DEFAULT 'en_revision' NOT NULL,
  "created_by" varchar(255),
  "created_at" timestamp DEFAULT now() NOT NULL,
  "responded_at" timestamp,
  "responder_name" varchar(120),
  "response_comment" text,
  "response_source" varchar(20)
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "project_delivery_project_idx" ON "project_delivery" ("project_id","created_at" DESC);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "project_survey" (
  "project_id" varchar(255) PRIMARY KEY NOT NULL REFERENCES "project"("id") ON DELETE cascade,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
  "contact_id" varchar(255) REFERENCES "contact"("id") ON DELETE cascade,
  "responsible_user_id" varchar(255),
  "quality" integer NOT NULL,
  "timing" integer NOT NULL,
  "attention" integer NOT NULL,
  "communication" integer NOT NULL,
  "overall" integer NOT NULL,
  "comment" text,
  "answered_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "project_survey_org_contact_idx" ON "project_survey" ("organization_id","contact_id");--> statement-breakpoint
ALTER TABLE "expense" ADD COLUMN IF NOT EXISTS "project_id" varchar(255) REFERENCES "project"("id") ON DELETE set null;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "expense_org_project_idx" ON "expense" ("organization_id","project_id");
