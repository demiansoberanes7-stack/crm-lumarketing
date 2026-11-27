-- 0101 — Historial append-only de asignación de leads (032).
CREATE TABLE IF NOT EXISTS "lead_asignacion_evento" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "lead_id" varchar(255) NOT NULL REFERENCES "lead"("id") ON DELETE CASCADE,
  "assigned_user_id" varchar(255) NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "assigned_by_user_id" varchar(255) REFERENCES "user"("id") ON DELETE SET NULL,
  "created_at" timestamp NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "lead_asignacion_org_lead_idx" ON "lead_asignacion_evento" ("organization_id","lead_id","created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "lead_asignacion_org_user_idx" ON "lead_asignacion_evento" ("organization_id","assigned_user_id");
