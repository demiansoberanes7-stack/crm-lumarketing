-- 0096 — Historial append-only para el estado comercial de publicaciones.
CREATE TABLE IF NOT EXISTS "property_listing_event" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "property_listing_id" varchar(255) NOT NULL,
  "from_status" varchar(20),
  "to_status" varchar(20) NOT NULL,
  "actor_user_id" varchar(255) REFERENCES "user"("id") ON DELETE SET NULL,
  "reason" varchar(500),
  "occurred_at" timestamp NOT NULL DEFAULT now(),
  CONSTRAINT "property_listing_event_org_listing_fk" FOREIGN KEY ("organization_id", "property_listing_id") REFERENCES "property_listing"("organization_id", "id") ON DELETE CASCADE,
  CONSTRAINT "property_listing_event_from_status_check" CHECK (
    "from_status" IS NULL OR "from_status" IN ('borrador', 'activa', 'apartada', 'vendida', 'rentada', 'retirada')
  ),
  CONSTRAINT "property_listing_event_to_status_check" CHECK (
    "to_status" IN ('borrador', 'activa', 'apartada', 'vendida', 'rentada', 'retirada')
  )
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "property_listing_event_org_listing_time_idx"
  ON "property_listing_event" ("organization_id", "property_listing_id", "occurred_at");
