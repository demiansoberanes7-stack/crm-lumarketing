-- 0098 — Metadata de fotos privadas de inmuebles.
CREATE TABLE IF NOT EXISTS "property_photo" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "property_id" varchar(255) NOT NULL,
  "storage_path" varchar(512) NOT NULL,
  "mime_type" varchar(50) NOT NULL,
  "bytes" integer NOT NULL,
  "sha256" varchar(64) NOT NULL,
  "width" integer,
  "height" integer,
  "alt_text" varchar(255),
  "position" integer NOT NULL DEFAULT 0,
  "is_primary" boolean NOT NULL DEFAULT false,
  "uploaded_by" varchar(255) REFERENCES "user"("id") ON DELETE SET NULL,
  "created_at" timestamp NOT NULL DEFAULT now(),
  CONSTRAINT "property_photo_org_property_fk" FOREIGN KEY ("organization_id", "property_id") REFERENCES "property"("organization_id", "id") ON DELETE CASCADE,
  CONSTRAINT "property_photo_mime_check" CHECK ("mime_type" IN ('image/jpeg', 'image/png')),
  CONSTRAINT "property_photo_bytes_check" CHECK ("bytes" > 0 AND "bytes" <= 10485760),
  CONSTRAINT "property_photo_position_check" CHECK ("position" >= 0)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "property_photo_org_property_position_idx"
  ON "property_photo" ("organization_id", "property_id", "position");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "property_photo_one_primary_uq"
  ON "property_photo" ("organization_id", "property_id")
  WHERE "is_primary" = true;
