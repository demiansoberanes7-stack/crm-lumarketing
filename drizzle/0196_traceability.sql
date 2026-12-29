-- Trazabilidad de la campaña a la venta. Solo agrega columnas, índices y una
-- tabla; ninguna fila se borra. Se puede correr varias veces.

-- 1. Cada toque guarda los números que entrega la plataforma y una llave propia
--    para que el reintento de un webhook no lo anote dos veces.
ALTER TABLE "attribution_event" ADD COLUMN IF NOT EXISTS "platform" varchar(30);--> statement-breakpoint
ALTER TABLE "attribution_event" ADD COLUMN IF NOT EXISTS "campaign_external_id" varchar(64);--> statement-breakpoint
ALTER TABLE "attribution_event" ADD COLUMN IF NOT EXISTS "ad_set_external_id" varchar(64);--> statement-breakpoint
ALTER TABLE "attribution_event" ADD COLUMN IF NOT EXISTS "ad_external_id" varchar(64);--> statement-breakpoint
ALTER TABLE "attribution_event" ADD COLUMN IF NOT EXISTS "ad_name" varchar(255);--> statement-breakpoint
ALTER TABLE "attribution_event" ADD COLUMN IF NOT EXISTS "form_external_id" varchar(64);--> statement-breakpoint
ALTER TABLE "attribution_event" ADD COLUMN IF NOT EXISTS "lead_external_id" varchar(255);--> statement-breakpoint
ALTER TABLE "attribution_event" ADD COLUMN IF NOT EXISTS "click_id_type" varchar(20);--> statement-breakpoint
ALTER TABLE "attribution_event" ADD COLUMN IF NOT EXISTS "landing_path" varchar(512);--> statement-breakpoint
ALTER TABLE "attribution_event" ADD COLUMN IF NOT EXISTS "dedupe_key" varchar(255);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "attribution_event_dedupe_uq" ON "attribution_event" ("organization_id", "dedupe_key") WHERE "dedupe_key" IS NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "attribution_event_org_ad_idx" ON "attribution_event" ("organization_id", "ad_external_id") WHERE "ad_external_id" IS NOT NULL;--> statement-breakpoint

-- 2. Anuncio y conjunto del formulario instantáneo de Meta.
ALTER TABLE "meta_form_lead" ADD COLUMN IF NOT EXISTS "ad_id" varchar(64);--> statement-breakpoint
ALTER TABLE "meta_form_lead" ADD COLUMN IF NOT EXISTS "ad_set_id" varchar(64);--> statement-breakpoint
ALTER TABLE "meta_form_lead" ADD COLUMN IF NOT EXISTS "ad_set_name" varchar(255);--> statement-breakpoint
ALTER TABLE "ad_creative" ADD COLUMN IF NOT EXISTS "status" varchar(30);--> statement-breakpoint
ALTER TABLE "ad_creative" ADD COLUMN IF NOT EXISTS "updated_at" timestamp DEFAULT now() NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "ad_creative_org_external_uq" ON "ad_creative" ("organization_id", "external_id") WHERE "external_id" IS NOT NULL;--> statement-breakpoint

-- 3. Lo que faltaba unir entre oportunidad, cotización, negociación y gasto.
ALTER TABLE "quote" ADD COLUMN IF NOT EXISTS "lead_id" varchar(255) REFERENCES "lead"("id") ON DELETE set null;--> statement-breakpoint
ALTER TABLE "quote" ADD COLUMN IF NOT EXISTS "accepted_at" timestamp;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "quote_lead_idx" ON "quote" ("lead_id");--> statement-breakpoint
ALTER TABLE "expediente" ADD COLUMN IF NOT EXISTS "contact_id" varchar(255) REFERENCES "contact"("id") ON DELETE set null;--> statement-breakpoint
ALTER TABLE "expediente" ADD COLUMN IF NOT EXISTS "closed_at" timestamp;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "expediente_contact_idx" ON "expediente" ("contact_id");--> statement-breakpoint
ALTER TABLE "expense" ADD COLUMN IF NOT EXISTS "supplier_id" varchar(255) REFERENCES "supplier"("id") ON DELETE set null;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "expense_supplier_idx" ON "expense" ("supplier_id");--> statement-breakpoint

-- 4. Envíos a Meta que se reintentan y eventos con origen y resultado.
ALTER TABLE "conversion_event" ADD COLUMN IF NOT EXISTS "attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "conversion_event" ADD COLUMN IF NOT EXISTS "next_run_at" timestamp;--> statement-breakpoint
ALTER TABLE "conversion_event" ADD COLUMN IF NOT EXISTS "custom_data" jsonb;--> statement-breakpoint
ALTER TABLE "conversion_event" ADD COLUMN IF NOT EXISTS "occurred_at" timestamp;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "conversion_event_retry_idx" ON "conversion_event" ("next_run_at") WHERE "next_run_at" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "app_event" ADD COLUMN IF NOT EXISTS "source" varchar(40) DEFAULT 'crm' NOT NULL;--> statement-breakpoint
ALTER TABLE "app_event" ADD COLUMN IF NOT EXISTS "occurred_at" timestamp;--> statement-breakpoint
ALTER TABLE "app_event" ADD COLUMN IF NOT EXISTS "error_history" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint

-- 5. Posibles duplicados: se proponen, los decide una persona y no se fusionan.
CREATE TABLE IF NOT EXISTS "contact_match" (
	"id" varchar(255) PRIMARY KEY NOT NULL,
	"organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
	"contact_a_id" varchar(255) NOT NULL REFERENCES "contact"("id") ON DELETE cascade,
	"contact_b_id" varchar(255) NOT NULL REFERENCES "contact"("id") ON DELETE cascade,
	"decision" varchar(20) NOT NULL,
	"signals" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"decided_by" varchar(255) REFERENCES "user"("id") ON DELETE set null,
	"decided_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "contact_match_order_check" CHECK ("contact_a_id" < "contact_b_id"),
	CONSTRAINT "contact_match_decision_check" CHECK ("decision" IN ('misma_persona', 'distintas'))
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "contact_match_pair_uq" ON "contact_match" ("organization_id", "contact_a_id", "contact_b_id");--> statement-breakpoint
ALTER TABLE "contact_match" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint

-- 6. Relleno con lo que ya estaba guardado. Nada se deduce: solo se copia un
--    dato existente o se une lo que tiene una sola respuesta posible.
UPDATE "attribution_event" AS a SET
	"platform" = 'meta_ads',
	"ad_external_id" = CASE WHEN ad."source_type" = 'ad' THEN left(ad."source_id", 64) END,
	"ad_name" = left(ad."headline", 255),
	"click_id_type" = CASE WHEN a."click_id" IS NOT NULL THEN 'ctwa_clid' END,
	-- El titular del anuncio se había anotado como si fuera el nombre de la campaña.
	"campaign_name" = CASE WHEN a."campaign_name" = left(ad."headline", 255) OR a."campaign_name" = ad."source_id" THEN NULL ELSE a."campaign_name" END
FROM "ad_attribution" ad
WHERE a."platform" IS NULL AND a."organization_id" = ad."organization_id" AND a."contact_id" = ad."contact_id"
	AND a."click_id" IS NOT NULL AND a."click_id" = ad."ctwa_clid";--> statement-breakpoint
UPDATE "attribution_event" AS a SET
	"platform" = 'meta_ads', "campaign_external_id" = f."campaign_id", "ad_name" = f."ad_name",
	"form_external_id" = f."form_id", "lead_external_id" = f."meta_lead_id", "dedupe_key" = 'meta_lead:' || f."meta_lead_id"
FROM (
	SELECT DISTINCT ON (m."organization_id", m."contact_id", m."submitted_at") m.*, e."id" AS event_id
	FROM "meta_form_lead" m
	JOIN "attribution_event" e ON e."organization_id" = m."organization_id" AND e."contact_id" = m."contact_id"
		AND e."occurred_at" = m."submitted_at" AND e."medium" = 'formulario' AND e."touch_type" = 'last' AND e."dedupe_key" IS NULL
	ORDER BY m."organization_id", m."contact_id", m."submitted_at", m."id", e."id"
) f
WHERE a."id" = f.event_id
	AND NOT EXISTS (SELECT 1 FROM "attribution_event" d WHERE d."organization_id" = f."organization_id" AND d."dedupe_key" = 'meta_lead:' || f."meta_lead_id");--> statement-breakpoint
UPDATE "quote" AS q SET "lead_id" = l."id"
FROM (SELECT "organization_id", "contact_id", min("id") AS "id" FROM "lead" GROUP BY 1, 2 HAVING count(*) = 1) l
WHERE q."lead_id" IS NULL AND q."contact_id" = l."contact_id" AND q."organization_id" = l."organization_id";--> statement-breakpoint
UPDATE "quote" AS q SET "accepted_at" = e."at"
FROM (SELECT "organization_id", "quote_id", min("created_at") AS "at" FROM "quote_event" WHERE "event_type" = 'accepted' GROUP BY 1, 2) e
WHERE q."accepted_at" IS NULL AND q."status" = 'accepted' AND q."id" = e."quote_id" AND q."organization_id" = e."organization_id";--> statement-breakpoint
UPDATE "expediente" AS x SET "contact_id" = coalesce(x."contact_id", p."contact_id"), "closed_at" = coalesce(x."closed_at", p."fecha")
FROM "payment" p
WHERE x."status" = 'cerrado' AND p."expediente_id" = x."id" AND p."organization_id" = x."organization_id"
	AND (x."closed_at" IS NULL OR (x."contact_id" IS NULL AND p."contact_id" IS NOT NULL));--> statement-breakpoint
UPDATE "expense" AS e SET "supplier_id" = s."id"
FROM (SELECT "organization_id", lower(btrim("name")) AS "key", min("id") AS "id" FROM "supplier" GROUP BY 1, 2 HAVING count(*) = 1) s
WHERE e."supplier_id" IS NULL AND e."proveedor" IS NOT NULL AND lower(btrim(e."proveedor")) = s."key" AND e."organization_id" = s."organization_id";
