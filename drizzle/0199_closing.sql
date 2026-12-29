-- Las pendientes corren en una sola transacción: sin esto, lo que las anteriores dejaron por
-- revisar al final impediría cambiar las tablas.
SET CONSTRAINTS ALL IMMEDIATE;--> statement-breakpoint
-- Cierres: uno por operación, no uno por persona. Junta cliente, oportunidad,
-- propiedad, asesor y monto; contrato, expediente y cobros apuntan a él.
-- Solo agrega. `contact.closed_at` se conserva como resumen del último cierre.
CREATE TABLE IF NOT EXISTS "closing" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
  "contact_id" varchar(255) NOT NULL,
  "lead_id" varchar(255) REFERENCES "lead"("id") ON DELETE set null,
  "product_id" varchar(255) REFERENCES "catalog_product"("id") ON DELETE set null,
  "offer_id" varchar(255) REFERENCES "property_offer"("id") ON DELETE set null,
  "quote_id" varchar(255) REFERENCES "quote"("id") ON DELETE set null,
  "advisor_user_id" varchar(255) REFERENCES "user"("id") ON DELETE set null,
  "amount_cents" bigint,
  "currency" varchar(10) DEFAULT 'MXN' NOT NULL,
  "closed_at" timestamp NOT NULL,
  "notes" text,
  "created_by" varchar(255) REFERENCES "user"("id") ON DELETE set null,
  "voided_at" timestamp,
  "voided_by" varchar(255) REFERENCES "user"("id") ON DELETE set null,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "closing_amount_check" CHECK ("amount_cents" IS NULL OR "amount_cents" > 0)
);--> statement-breakpoint
ALTER TABLE "closing" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "closing_org_id_uq" ON "closing" ("organization_id", "id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "closing_org_closed_idx" ON "closing" ("organization_id", "closed_at") WHERE "voided_at" IS NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "closing_org_contact_idx" ON "closing" ("organization_id", "contact_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "closing_org_offer_uq" ON "closing" ("organization_id", "offer_id") WHERE "voided_at" IS NULL AND "offer_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "closing_org_quote_uq" ON "closing" ("organization_id", "quote_id") WHERE "voided_at" IS NULL AND "quote_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "lead" ADD COLUMN IF NOT EXISTS "product_id" varchar(255) REFERENCES "catalog_product"("id") ON DELETE set null;--> statement-breakpoint
ALTER TABLE "property_offer" ADD COLUMN IF NOT EXISTS "lead_id" varchar(255) REFERENCES "lead"("id") ON DELETE set null;--> statement-breakpoint
ALTER TABLE "charge" ADD COLUMN IF NOT EXISTS "closing_id" varchar(255) REFERENCES "closing"("id") ON DELETE set null;--> statement-breakpoint
ALTER TABLE "contract_document" ADD COLUMN IF NOT EXISTS "closing_id" varchar(255) REFERENCES "closing"("id") ON DELETE set null;--> statement-breakpoint
ALTER TABLE "expediente" ADD COLUMN IF NOT EXISTS "closing_id" varchar(255) REFERENCES "closing"("id") ON DELETE set null;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "charge_org_closing_idx" ON "charge" ("organization_id", "closing_id") WHERE "closing_id" IS NOT NULL;--> statement-breakpoint
-- Lo ya marcado en la ficha pasa a ser un cierre, sin inventar propiedad ni monto.
INSERT INTO "closing" ("id", "organization_id", "contact_id", "advisor_user_id", "closed_at", "created_by")
	SELECT 'cls_' || md5(c."id"), c."organization_id", c."id", c."assigned_user_id", c."closed_at", c."closed_by" FROM "contact" c WHERE c."closed_at" IS NOT NULL
	ON CONFLICT DO NOTHING;--> statement-breakpoint
-- Una oferta toma su oportunidad solo si el cliente tiene una y nada más una, y con cliente y
-- propiedad vigentes: una oferta huérfana no se puede tocar.
UPDATE "property_offer" o SET "lead_id" = l."id" FROM (SELECT "organization_id", "contact_id", min("id") AS "id" FROM "lead" GROUP BY 1, 2 HAVING count(*) = 1) l
	WHERE o."lead_id" IS NULL AND l."organization_id" = o."organization_id" AND l."contact_id" = o."contact_id"
		AND EXISTS (SELECT 1 FROM "catalog_product" p WHERE p."id" = o."property_id" AND p."organization_id" = o."organization_id");--> statement-breakpoint
-- Nadie apunta a otro negocio (ver 0197). Un cliente con cierres no se puede borrar: se archiva.
DO $$
DECLARE
	r record;
	rel text;
BEGIN
	FOR r IN SELECT * FROM (VALUES
		('closing', 'contact_id', 'contact'), ('closing', 'lead_id', 'lead'), ('closing', 'product_id', 'catalog_product'),
		('closing', 'offer_id', 'property_offer'), ('closing', 'quote_id', 'quote'),
		('lead', 'product_id', 'catalog_product'), ('property_offer', 'lead_id', 'lead'),
		('charge', 'closing_id', 'closing'), ('contract_document', 'closing_id', 'closing'),
		('expediente', 'closing_id', 'closing')
	) AS t(child, col, parent)
	LOOP
		rel := left(format('%s_%s_org_fk', r.child, r.col), 63);
		CONTINUE WHEN EXISTS (SELECT 1 FROM pg_constraint WHERE conname = rel AND conrelid = to_regclass(format('%I', r.child)));
		EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY (organization_id, %I) REFERENCES %I(organization_id, id) DEFERRABLE INITIALLY DEFERRED', r.child, rel, r.col, r.parent);
	END LOOP;
END $$;
