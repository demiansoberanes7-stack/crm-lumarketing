-- Módulo ADS, etapa 1: publicaciones en Facebook e Instagram. Solo agrega una tabla.
CREATE TABLE IF NOT EXISTS "social_post" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
  "created_by" varchar(255) REFERENCES "user"("id") ON DELETE set null,
  "request_key" varchar(64) NOT NULL,
  "product_id" varchar(255) REFERENCES "catalog_product"("id") ON DELETE set null,
  "body" text DEFAULT '' NOT NULL,
  "link" text,
  "photos" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "scheduled_at" timestamp,
  "facebook_status" varchar(10) DEFAULT 'off' NOT NULL,
  "facebook_post_id" varchar(255),
  "facebook_url" text,
  "facebook_error" text,
  "facebook_attempts" integer DEFAULT 0 NOT NULL,
  "facebook_try_at" timestamp,
  "instagram_status" varchar(10) DEFAULT 'off' NOT NULL,
  "instagram_container_id" varchar(255),
  "instagram_post_id" varchar(255),
  "instagram_url" text,
  "instagram_error" text,
  "instagram_attempts" integer DEFAULT 0 NOT NULL,
  "instagram_try_at" timestamp,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "social_post_facebook_status_check" CHECK ("facebook_status" in ('off', 'draft', 'waiting', 'sending', 'scheduled', 'published', 'failed')),
  CONSTRAINT "social_post_instagram_status_check" CHECK ("instagram_status" in ('off', 'draft', 'waiting', 'sending', 'published', 'failed'))
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "social_post_request_uq" ON "social_post" ("organization_id", "request_key");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "social_post_org_idx" ON "social_post" ("organization_id", "created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "social_post_facebook_due_idx" ON "social_post" ("facebook_try_at") WHERE "facebook_try_at" IS NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "social_post_instagram_due_idx" ON "social_post" ("instagram_try_at") WHERE "instagram_try_at" IS NOT NULL;
