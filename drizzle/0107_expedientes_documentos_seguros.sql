-- 0107 — Expedientes privados: idempotencia e historial append-only de documentos.
-- Aditiva y compatible con las filas creadas por 0102.

ALTER TABLE "expediente"
  ADD COLUMN IF NOT EXISTS "idempotency_key" varchar(200),
  ADD COLUMN IF NOT EXISTS "request_hash" varchar(64);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "expediente_org_idempotency_uq"
  ON "expediente" ("organization_id", "idempotency_key")
  WHERE "idempotency_key" IS NOT NULL;
--> statement-breakpoint
ALTER TABLE "expediente_documento"
  ADD COLUMN IF NOT EXISTS "idempotency_key" varchar(200),
  ADD COLUMN IF NOT EXISTS "request_hash" varchar(64);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "expediente_doc_org_idempotency_uq"
  ON "expediente_documento" ("organization_id", "idempotency_key")
  WHERE "idempotency_key" IS NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "expediente_documento_evento" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "documento_id" varchar(255) NOT NULL,
  "event_type" varchar(40) NOT NULL,
  "from_status" varchar(20),
  "to_status" varchar(20),
  "notes" text,
  "idempotency_key" varchar(240) NOT NULL,
  "request_hash" varchar(64) NOT NULL,
  "actor_user_id" varchar(255) REFERENCES "user"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "expediente_doc_evento_org_doc_fk"
    FOREIGN KEY ("organization_id", "documento_id")
    REFERENCES "expediente_documento"("organization_id", "id")
    ON DELETE CASCADE,
  CONSTRAINT "expediente_doc_evento_type_check"
    CHECK ("event_type" IN ('documento_subido', 'documento_estado_actualizado')),
  CONSTRAINT "expediente_doc_evento_from_status_check"
    CHECK ("from_status" IS NULL OR "from_status" IN ('pendiente', 'en_revision', 'aprobado', 'rechazado')),
  CONSTRAINT "expediente_doc_evento_to_status_check"
    CHECK ("to_status" IN ('pendiente', 'en_revision', 'aprobado', 'rechazado'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "expediente_doc_evento_org_id_uq"
  ON "expediente_documento_evento" ("organization_id", "id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "expediente_doc_evento_org_idempotency_uq"
  ON "expediente_documento_evento" ("organization_id", "idempotency_key");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "expediente_doc_evento_org_doc_time_idx"
  ON "expediente_documento_evento" ("organization_id", "documento_id", "created_at");
