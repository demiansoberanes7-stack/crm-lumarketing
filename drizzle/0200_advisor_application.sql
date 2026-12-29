-- Personas que piden ser asesores desde la página pública. Solo agrega una tabla.
CREATE TABLE IF NOT EXISTS "advisor_application" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
  "request_id" varchar(64) NOT NULL,
  "status" varchar(16) DEFAULT 'pendiente' NOT NULL,
  "name" varchar(120) NOT NULL,
  "phone" varchar(32) NOT NULL,
  "email" varchar(160) NOT NULL,
  "zone" varchar(120),
  "experience" varchar(40),
  "message" varchar(1000),
  "reviewed_by" varchar(255) REFERENCES "user"("id") ON DELETE set null,
  "reviewed_at" timestamp,
  "created_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "advisor_application_status_check" CHECK ("status" IN ('pendiente', 'aceptada', 'descartada'))
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "advisor_application_request_uq" ON "advisor_application" ("organization_id", "request_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "advisor_application_org_status_idx" ON "advisor_application" ("organization_id", "status", "created_at");--> statement-breakpoint
ALTER TABLE "advisor_application" ENABLE ROW LEVEL SECURITY;
