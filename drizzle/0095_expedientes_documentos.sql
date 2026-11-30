-- 0095 — expedientes con carpetas de documentos PDF

CREATE TABLE IF NOT EXISTS "expediente_documento" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL,
  "scope" varchar(20) NOT NULL,
  "owner_id" varchar(255) NOT NULL,
  "folder" varchar(80) NOT NULL,
  "name" varchar(255) NOT NULL,
  "storage_path" varchar(512) NOT NULL,
  "bytes" integer NOT NULL,
  "mime_type" varchar(32) NOT NULL DEFAULT 'application/pdf',
  "uploaded_by" varchar(255),
  "created_at" timestamp NOT NULL DEFAULT now()
);
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "expediente_documento" ADD CONSTRAINT "expediente_documento_org_fk"
    FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "expediente_documento" ADD CONSTRAINT "expediente_documento_uploaded_by_fk"
    FOREIGN KEY ("uploaded_by") REFERENCES "public"."user"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "expediente_documento_org_idx" ON "expediente_documento" ("organization_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "expediente_documento_owner_idx" ON "expediente_documento" ("organization_id", "scope", "owner_id");
