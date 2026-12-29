-- Resultados que se le devuelven a Google Ads: uno por oportunidad y por tipo. Solo agrega una tabla.
SET CONSTRAINTS ALL IMMEDIATE;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "google_conversion" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
  "lead_id" varchar(255) NOT NULL,
  "service" varchar(40) NOT NULL,
  "click_id" varchar(255) NOT NULL,
  "click_id_type" varchar(20) NOT NULL,
  "status" varchar(20) DEFAULT 'pending' NOT NULL,
  "attempts" integer DEFAULT 0 NOT NULL,
  "next_run_at" timestamp,
  "request_id" varchar(255),
  "error" text,
  "value_cents" bigint,
  "currency" varchar(10),
  "occurred_at" timestamp NOT NULL,
  "sent_at" timestamp,
  "created_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "google_conversion_status_check" CHECK ("status" IN ('pending', 'sent', 'accepted', 'failed', 'skipped')),
  CONSTRAINT "google_conversion_lead_id_org_fk" FOREIGN KEY ("organization_id", "lead_id") REFERENCES "lead"("organization_id", "id") ON DELETE cascade
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "google_conversion_lead_service_uq" ON "google_conversion" ("organization_id", "lead_id", "service");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "google_conversion_due_idx" ON "google_conversion" ("next_run_at") WHERE "next_run_at" IS NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "google_conversion_org_created_idx" ON "google_conversion" ("organization_id", "service", "created_at");--> statement-breakpoint
ALTER TABLE "google_conversion" ENABLE ROW LEVEL SECURITY;
