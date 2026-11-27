-- 0095 — Base del inventario inmobiliario.
-- Propiedad física y oferta son entidades separadas para permitir venta+renta.
CREATE TABLE IF NOT EXISTS "property" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "code" varchar(50) NOT NULL,
  "type" varchar(30) NOT NULL,
  "address" varchar(500) NOT NULL,
  "city" varchar(120) NOT NULL,
  "neighborhood" varchar(120) NOT NULL,
  "area_m2" numeric(12,2),
  "bedrooms" integer,
  "bathrooms" numeric(4,1),
  "parking" integer,
  "description" text,
  "latitude" numeric(10,7),
  "longitude" numeric(10,7),
  "archived_at" timestamp,
  "created_by" varchar(255) REFERENCES "user"("id") ON DELETE SET NULL,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now(),
  CONSTRAINT "property_type_check" CHECK ("type" IN ('casa', 'departamento', 'terreno', 'local', 'otro')),
  CONSTRAINT "property_area_check" CHECK ("area_m2" IS NULL OR "area_m2" > 0),
  CONSTRAINT "property_bedrooms_check" CHECK ("bedrooms" IS NULL OR "bedrooms" >= 0),
  CONSTRAINT "property_bathrooms_check" CHECK ("bathrooms" IS NULL OR "bathrooms" >= 0),
  CONSTRAINT "property_parking_check" CHECK ("parking" IS NULL OR "parking" >= 0),
  CONSTRAINT "property_coordinates_check" CHECK (
    ("latitude" IS NULL AND "longitude" IS NULL) OR
    ("latitude" BETWEEN -90 AND 90 AND "longitude" BETWEEN -180 AND 180)
  )
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "property_org_code_uq" ON "property" ("organization_id", "code");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "property_org_id_uq" ON "property" ("organization_id", "id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "property_org_city_neighborhood_idx" ON "property" ("organization_id", "city", "neighborhood");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "property_org_type_idx" ON "property" ("organization_id", "type");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "property_listing" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "property_id" varchar(255) NOT NULL,
  "operation" varchar(10) NOT NULL,
  "price_cents" bigint NOT NULL,
  "currency" varchar(3) NOT NULL,
  "status" varchar(20) NOT NULL DEFAULT 'borrador',
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now(),
  CONSTRAINT "property_listing_org_property_fk" FOREIGN KEY ("organization_id", "property_id") REFERENCES "property"("organization_id", "id") ON DELETE CASCADE,
  CONSTRAINT "property_listing_operation_check" CHECK ("operation" IN ('venta', 'renta')),
  CONSTRAINT "property_listing_status_check" CHECK ("status" IN ('borrador', 'activa', 'apartada', 'vendida', 'rentada', 'retirada')),
  CONSTRAINT "property_listing_price_check" CHECK ("price_cents" >= 0),
  CONSTRAINT "property_listing_currency_check" CHECK ("currency" IN ('MXN', 'USD')),
  CONSTRAINT "property_listing_terminal_operation_check" CHECK (
    ("status" <> 'vendida' OR "operation" = 'venta') AND
    ("status" <> 'rentada' OR "operation" = 'renta')
  )
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "property_listing_org_id_uq" ON "property_listing" ("organization_id", "id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "property_listing_org_property_open_operation_uq"
  ON "property_listing" ("organization_id", "property_id", "operation")
  WHERE "status" IN ('borrador', 'activa', 'apartada');
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "property_listing_org_status_operation_idx"
  ON "property_listing" ("organization_id", "status", "operation");
