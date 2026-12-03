-- 0104 — Archivar elaboraciones sin borrar historial ni revertir consumos.
ALTER TABLE "modulo_insumos_production"
  ADD COLUMN IF NOT EXISTS "archived_at" timestamp;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "modulo_insumos_production_org_archived_date_idx"
  ON "modulo_insumos_production" ("organization_id", "archived_at", "created_at");
