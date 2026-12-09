-- 0108 — Contratos generados guardados por organización.
CREATE TABLE IF NOT EXISTS "contract_document" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
  "contact_id" varchar(255) REFERENCES "contact"("id") ON DELETE set null,
  "title" varchar(255) NOT NULL,
  "template" varchar(80) NOT NULL DEFAULT 'corretaje',
  "campos" jsonb NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "contract_document_org_created_idx"
  ON "contract_document" ("organization_id", "created_at");
