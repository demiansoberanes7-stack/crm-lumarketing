-- 0102 — Insumos + Instructivos. Todas las tablas nuevas tienen prefijo propio.
-- Lee catalog_product / product_cost_line; no altera sus columnas ni sus fórmulas.

CREATE TABLE IF NOT EXISTS "modulo_insumos_material" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "name" varchar(255) NOT NULL,
  "unit" varchar(16) NOT NULL,
  "unit_price_cents" integer,
  "minimum_quantity" numeric(14,4),
  "active" boolean NOT NULL DEFAULT true,
  "inventory_initialized_at" timestamp,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now(),
  CONSTRAINT "modulo_insumos_material_minimum_check" CHECK ("minimum_quantity" IS NULL OR "minimum_quantity" >= 0),
  CONSTRAINT "modulo_insumos_material_price_check" CHECK ("unit_price_cents" IS NULL OR "unit_price_cents" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "modulo_insumos_material_org_name_unit_uq"
  ON "modulo_insumos_material" ("organization_id", "name", "unit");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "modulo_insumos_material_org_active_idx"
  ON "modulo_insumos_material" ("organization_id", "active", "name");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "modulo_insumos_instructive" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "product_id" varchar(255) REFERENCES "catalog_product"("id") ON DELETE SET NULL,
  "name" varchar(255) NOT NULL,
  "active" boolean NOT NULL DEFAULT true,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "modulo_insumos_instruction_org_idx"
  ON "modulo_insumos_instructive" ("organization_id", "active", "name");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "modulo_insumos_instruction_product_idx"
  ON "modulo_insumos_instructive" ("product_id");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "modulo_insumos_instruction_version" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "instruction_id" varchar(255) NOT NULL REFERENCES "modulo_insumos_instructive"("id") ON DELETE CASCADE,
  "version" integer NOT NULL,
  "instructions_text" text NOT NULL DEFAULT '',
  "lines" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "source_recipe_hash" varchar(64),
  "source_recipe_updated_at" timestamp,
  "created_by" varchar(255),
  "created_at" timestamp NOT NULL DEFAULT now(),
  CONSTRAINT "modulo_insumos_instruction_version_positive_check" CHECK ("version" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "modulo_insumos_instruction_version_uq"
  ON "modulo_insumos_instruction_version" ("organization_id", "instruction_id", "version");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "modulo_insumos_instruction_version_latest_idx"
  ON "modulo_insumos_instruction_version" ("instruction_id", "version");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "modulo_insumos_production" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "instruction_id" varchar(255) NOT NULL REFERENCES "modulo_insumos_instructive"("id") ON DELETE RESTRICT,
  "instruction_version_id" varchar(255) NOT NULL REFERENCES "modulo_insumos_instruction_version"("id") ON DELETE RESTRICT,
  "product_id" varchar(255) REFERENCES "catalog_product"("id") ON DELETE SET NULL,
  "pieces" integer NOT NULL,
  "cost_cents" integer NOT NULL,
  "waste_cost_cents" integer NOT NULL,
  "idempotency_key" varchar(255) NOT NULL,
  "created_by" varchar(255),
  "created_at" timestamp NOT NULL DEFAULT now(),
  CONSTRAINT "modulo_insumos_production_pieces_check" CHECK ("pieces" >= 0),
  CONSTRAINT "modulo_insumos_production_cost_check" CHECK ("cost_cents" >= 0 AND "waste_cost_cents" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "modulo_insumos_production_org_idempotency_uq"
  ON "modulo_insumos_production" ("organization_id", "idempotency_key");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "modulo_insumos_production_org_date_idx"
  ON "modulo_insumos_production" ("organization_id", "created_at");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "modulo_insumos_movement" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "material_id" varchar(255) NOT NULL REFERENCES "modulo_insumos_material"("id") ON DELETE RESTRICT,
  "production_id" varchar(255) REFERENCES "modulo_insumos_production"("id") ON DELETE RESTRICT,
  "kind" varchar(20) NOT NULL,
  "quantity_delta" numeric(14,4) NOT NULL,
  "note" text,
  "created_by" varchar(255),
  "created_at" timestamp NOT NULL DEFAULT now(),
  CONSTRAINT "modulo_insumos_movement_kind_check" CHECK ("kind" IN ('opening', 'adjustment', 'production'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "modulo_insumos_movement_material_idx"
  ON "modulo_insumos_movement" ("organization_id", "material_id", "created_at");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "modulo_insumos_movement_production_material_uq"
  ON "modulo_insumos_movement" ("organization_id", "production_id", "material_id")
  WHERE "production_id" IS NOT NULL;
