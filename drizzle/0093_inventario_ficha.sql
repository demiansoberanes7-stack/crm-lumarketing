-- 0093 — inventario unificado (producto / inmueble)
--
-- Una sola ficha comercial para productos, servicios e inmuebles. `available`
-- sigue siendo la bandera heredada de «cotizable»; `estado` es el estado
-- comercial visible en la ficha.

ALTER TABLE "catalog_product" ADD COLUMN IF NOT EXISTS "tipo" varchar(32) NOT NULL DEFAULT 'producto';
--> statement-breakpoint
ALTER TABLE "catalog_product" ADD COLUMN IF NOT EXISTS "estado" varchar(32) NOT NULL DEFAULT 'disponible';
--> statement-breakpoint
ALTER TABLE "catalog_product" ADD COLUMN IF NOT EXISTS "caracteristicas" jsonb;
--> statement-breakpoint
UPDATE "catalog_product" SET "estado" = 'retirado' WHERE "available" = false;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "catalog_product"
    ADD CONSTRAINT "catalog_product_tipo_check"
    CHECK ("tipo" IN ('producto', 'inmueble'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "catalog_product"
    ADD CONSTRAINT "catalog_product_estado_check"
    CHECK ("estado" IN ('disponible', 'reservado', 'vendido', 'rentado', 'retirado'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "catalog_product_org_tipo_idx"
  ON "catalog_product" ("organization_id", "tipo");
