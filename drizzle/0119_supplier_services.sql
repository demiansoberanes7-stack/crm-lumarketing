ALTER TABLE "service_cost" ADD COLUMN IF NOT EXISTS "supplier_id" varchar(255) REFERENCES "supplier"("id") ON DELETE SET NULL;
ALTER TABLE "service_cost" ADD COLUMN IF NOT EXISTS "description" text;
ALTER TABLE "service_cost" ADD COLUMN IF NOT EXISTS "profit_percent_bps" integer NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS "service_cost_supplier_idx" ON "service_cost" ("organization_id", "supplier_id");
