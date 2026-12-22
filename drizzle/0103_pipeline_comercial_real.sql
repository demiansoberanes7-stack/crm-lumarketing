-- 0103 — Pipeline comercial real: email de contacto y propiedad del lead.
-- Ambas columnas son nullable para conservar todas las filas existentes.
ALTER TABLE "contact" ADD COLUMN IF NOT EXISTS "email" varchar(255);
--> statement-breakpoint
ALTER TABLE "lead" ADD COLUMN IF NOT EXISTS "property_id" varchar(255);
--> statement-breakpoint
-- SET NULL sobre la FK compuesta también intentaría anular organization_id
-- (NOT NULL). RESTRICT evita ese fallo: un inmueble referenciado no se borra.
ALTER TABLE "lead"
  ADD CONSTRAINT "lead_org_property_fk"
  FOREIGN KEY ("organization_id", "property_id")
  REFERENCES "property" ("organization_id", "id")
  ON DELETE RESTRICT;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "lead_org_property_idx"
  ON "lead" ("organization_id", "property_id");
--> statement-breakpoint
-- La asignación actual es la última por (created_at, id); el índice acompaña
-- exactamente ese orden y no modifica el historial append-only.
CREATE INDEX IF NOT EXISTS "lead_asignacion_org_lead_latest_idx"
  ON "lead_asignacion_evento" ("organization_id", "lead_id", "created_at" DESC, "id" DESC);
