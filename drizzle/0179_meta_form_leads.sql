-- Formularios de Meta (Lead Ads): envíos recibidos y avance que se le reporta a Meta.
CREATE TABLE IF NOT EXISTS "meta_form_lead" (
  "id" varchar(255) PRIMARY KEY,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
  "contact_id" varchar(255) REFERENCES "contact"("id") ON DELETE set null,
  "meta_lead_id" varchar(64) NOT NULL,
  "form_id" varchar(64) NOT NULL,
  "form_name" varchar(255),
  "campaign_id" varchar(64),
  "campaign_name" varchar(255),
  "ad_name" varchar(255),
  "platform" varchar(20),
  "answers" jsonb,
  "is_test" boolean DEFAULT false NOT NULL,
  "status" varchar(20) DEFAULT 'pending' NOT NULL,
  "error" text,
  "submitted_at" timestamp NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "meta_lead_event" (
  "id" varchar(255) PRIMARY KEY,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
  "form_lead_id" varchar(255) NOT NULL REFERENCES "meta_form_lead"("id") ON DELETE cascade,
  "event_name" varchar(60) NOT NULL,
  "occurred_at" timestamp NOT NULL,
  "status" varchar(20) DEFAULT 'pending' NOT NULL,
  "error" text,
  "sent_at" timestamp,
  "created_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "meta_form_lead_org_lead_uq" ON "meta_form_lead" ("organization_id","meta_lead_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "meta_form_lead_org_contact_idx" ON "meta_form_lead" ("organization_id","contact_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "meta_form_lead_org_submitted_idx" ON "meta_form_lead" ("organization_id","submitted_at");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "meta_lead_event_lead_name_uq" ON "meta_lead_event" ("form_lead_id","event_name");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "meta_lead_event_org_status_idx" ON "meta_lead_event" ("organization_id","status","occurred_at");
