ALTER TABLE "catalog_product"
  ADD COLUMN IF NOT EXISTS "commission_rate_bps" integer NOT NULL DEFAULT 0;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "catalog_product"
    ADD CONSTRAINT "catalog_product_commission_rate_check"
    CHECK ("commission_rate_bps" BETWEEN 0 AND 10000);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
