-- Proyecto al que pertenece un ingreso; los egresos ya lo guardan. Solo agrega.
ALTER TABLE "payment" ADD COLUMN IF NOT EXISTS "project_id" varchar(255) REFERENCES "project"("id") ON DELETE set null;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "payment_org_project_idx" ON "payment" ("organization_id","project_id");
