ALTER TABLE "catalog_product" ADD COLUMN IF NOT EXISTS "zone" varchar(255);
ALTER TABLE "catalog_product" ADD COLUMN IF NOT EXISTS "surface_m2" integer;
ALTER TABLE "catalog_product" ADD COLUMN IF NOT EXISTS "operation" varchar(20);
ALTER TABLE "property_offer" ADD COLUMN IF NOT EXISTS "closed_price_cents" integer;
ALTER TABLE "property_offer" ADD COLUMN IF NOT EXISTS "closed_at" timestamp;
CREATE INDEX IF NOT EXISTS "catalog_product_org_zone_idx"
  ON "catalog_product" ("organization_id", "zone");
CREATE INDEX IF NOT EXISTS "property_offer_org_closed_idx"
  ON "property_offer" ("organization_id", "closed_at");
