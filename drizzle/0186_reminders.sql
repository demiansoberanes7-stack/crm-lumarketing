-- Módulo de recordatorios. Solo agrega una tabla.
CREATE TABLE IF NOT EXISTS "reminder" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
  "title" varchar(160) NOT NULL,
  "notes" text,
  "assigned_user_id" varchar(255) REFERENCES "user"("id") ON DELETE set null,
  "created_by" varchar(255) REFERENCES "user"("id") ON DELETE set null,
  "repeat" varchar(10) NOT NULL,
  "every" integer DEFAULT 1 NOT NULL,
  "starts_on" date NOT NULL,
  "at_time" varchar(5) NOT NULL,
  "until_time" varchar(5),
  "active" boolean DEFAULT true NOT NULL,
  "next_at" timestamp,
  "pending_at" timestamp,
  "last_done_at" timestamp,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "reminder_repeat_check" CHECK ("repeat" in ('once', 'hours', 'days', 'weeks', 'months')),
  CONSTRAINT "reminder_every_check" CHECK ("every" > 0)
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "reminder_org_user_idx" ON "reminder" ("organization_id", "assigned_user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "reminder_due_idx" ON "reminder" ("next_at") WHERE "active" = true AND "next_at" IS NOT NULL;
