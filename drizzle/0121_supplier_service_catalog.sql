CREATE TABLE IF NOT EXISTS "supplier_service" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "supplier_id" varchar(255) NOT NULL REFERENCES "supplier"("id") ON DELETE CASCADE,
  "title" varchar(255) NOT NULL,
  "description" text,
  "cost_cents" integer NOT NULL DEFAULT 0,
  "profit_percent_bps" integer NOT NULL DEFAULT 0,
  "currency" varchar(10) NOT NULL DEFAULT 'MXN',
  "active" boolean NOT NULL DEFAULT true,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "supplier_service_org_supplier_idx" ON "supplier_service" ("organization_id", "supplier_id");
CREATE INDEX IF NOT EXISTS "supplier_service_org_active_idx" ON "supplier_service" ("organization_id", "active");

-- Rows created by the previous supplier-service UI lived in service_cost and
-- were incorrectly included as realized expenses by profitability metrics.
INSERT INTO "supplier_service" (
  "id", "organization_id", "supplier_id", "title", "description",
  "cost_cents", "profit_percent_bps", "currency", "active", "created_at", "updated_at"
)
SELECT
  "id", "organization_id", "supplier_id", "name", "description",
  "cost_cents", "profit_percent_bps", "currency", true, "created_at", "updated_at"
FROM "service_cost"
WHERE "supplier_id" IS NOT NULL
ON CONFLICT ("id") DO NOTHING;

DELETE FROM "service_cost" WHERE "supplier_id" IS NOT NULL;
