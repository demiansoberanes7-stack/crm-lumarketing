-- Historial diario de la salud de cada cliente.
CREATE TABLE IF NOT EXISTS "contact_health" (
  "contact_id" varchar(255) NOT NULL REFERENCES "contact"("id") ON DELETE cascade,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
  "day" date NOT NULL,
  "score" integer NOT NULL,
  PRIMARY KEY ("contact_id","day")
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "contact_health_org_day_idx" ON "contact_health" ("organization_id","day" DESC);
