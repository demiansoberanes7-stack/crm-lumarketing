-- Propiedades que manda el público desde la landing: esperan la aprobación de administración.
CREATE TABLE IF NOT EXISTS "property_submission" (
  "id" varchar(255) PRIMARY KEY,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
  "product_id" varchar(255) REFERENCES "catalog_product"("id") ON DELETE cascade,
  "request_id" varchar(64) NOT NULL,
  "status" varchar(16) DEFAULT 'pendiente' NOT NULL,
  "sender_name" varchar(120),
  "sender_phone" varchar(32),
  "sender_email" varchar(160),
  "reviewed_by" varchar(255) REFERENCES "user"("id") ON DELETE set null,
  "reviewed_at" timestamp,
  "created_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "property_submission_request_uq" ON "property_submission" ("organization_id", "request_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "property_submission_org_status_idx" ON "property_submission" ("organization_id", "status", "created_at");
