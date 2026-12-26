-- Cuentas de Google por negocio para leer Analytics y Search Console. Calendar sigue en google_credentials.
CREATE TABLE IF NOT EXISTS "google_connection" (
  "id" varchar(255) PRIMARY KEY,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
  "google_sub" varchar(255) NOT NULL,
  "email" varchar(320) NOT NULL,
  "client_id" varchar(255) NOT NULL,
  "scopes" text NOT NULL,
  "refresh_token" text NOT NULL,
  "access_token" text,
  "access_expires_at" timestamp,
  "status" varchar(16) DEFAULT 'connected' NOT NULL,
  "last_error" varchar(40),
  "created_by" varchar(255) REFERENCES "user"("id") ON DELETE set null,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "google_connection_status_check" CHECK ("status" in ('connected', 'needs_reauth', 'revoked', 'error'))
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "google_connection_org_sub_uq" ON "google_connection" ("organization_id","google_sub");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "google_service_link" (
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
  "service" varchar(40) NOT NULL,
  "connection_id" varchar(255) NOT NULL REFERENCES "google_connection"("id") ON DELETE cascade,
  "resource_id" varchar(500),
  "resource_name" varchar(500),
  "last_sync_at" timestamp,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  PRIMARY KEY ("organization_id","service")
);--> statement-breakpoint
ALTER TABLE "google_oauth_state" ADD COLUMN IF NOT EXISTS "service" varchar(40);--> statement-breakpoint
ALTER TABLE "google_oauth_state" ADD COLUMN IF NOT EXISTS "verifier" text;--> statement-breakpoint
ALTER TABLE "google_oauth_state" ADD COLUMN IF NOT EXISTS "scopes" text;
