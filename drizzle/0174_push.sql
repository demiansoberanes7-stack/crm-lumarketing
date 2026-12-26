-- Avisos en el celular: dispositivos, clave de la instancia y preferencias.
CREATE TABLE IF NOT EXISTS "push_key" (
  "id" varchar(16) PRIMARY KEY,
  "public_key" varchar(120) NOT NULL,
  "private_cipher" text NOT NULL,
  "private_iv" varchar(64) NOT NULL,
  "private_tag" varchar(64) NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "push_device" (
  "id" varchar(255) PRIMARY KEY,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
  "user_id" varchar(255) NOT NULL REFERENCES "user"("id") ON DELETE cascade,
  "endpoint_hash" varchar(64) NOT NULL,
  "subscription_cipher" text NOT NULL,
  "subscription_iv" varchar(64) NOT NULL,
  "subscription_tag" varchar(64) NOT NULL,
  "kind" varchar(16) NOT NULL,
  "browser" varchar(40) NOT NULL,
  "system" varchar(40) NOT NULL,
  "status" varchar(12) DEFAULT 'activa' NOT NULL,
  "last_notification_id" varchar(255),
  "last_accepted_at" timestamp,
  "last_error" varchar(300),
  "last_seen_at" timestamp DEFAULT now() NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "push_device_status_check" CHECK ("status" in ('activa', 'vencida'))
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "push_device_org_endpoint_uq" ON "push_device" ("organization_id","endpoint_hash");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "push_device_user_idx" ON "push_device" ("organization_id","user_id");--> statement-breakpoint
ALTER TABLE "notification" ADD COLUMN IF NOT EXISTS "push_opened_at" timestamp;--> statement-breakpoint
ALTER TABLE "alert_rule" ADD COLUMN IF NOT EXISTS "channels" jsonb DEFAULT '["email","push"]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "notification_preference" ADD COLUMN IF NOT EXISTS "muted_events" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "notification_preference" ADD COLUMN IF NOT EXISTS "push" jsonb;--> statement-breakpoint
ALTER TABLE "notification_preference" ADD COLUMN IF NOT EXISTS "timezone" varchar(64);
