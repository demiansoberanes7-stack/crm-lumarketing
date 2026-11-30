-- 0096 — expedientes creados por el usuario

CREATE TABLE IF NOT EXISTS "expediente" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL,
  "title" varchar(255) NOT NULL,
  "status" varchar(20) NOT NULL DEFAULT 'abierto',
  "created_by" varchar(255),
  "created_at" timestamp NOT NULL DEFAULT now()
);
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "expediente" ADD CONSTRAINT "expediente_org_fk"
    FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "expediente" ADD CONSTRAINT "expediente_created_by_fk"
    FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "expediente_org_idx" ON "expediente" ("organization_id");
