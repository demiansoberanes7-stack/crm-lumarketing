-- Integridad del ciclo comercial. Solo agrega reglas: no borra filas.
--
-- 1. Una sola oportunidad principal activa por contacto. Si alguna instalación ya
--    tiene dos, conserva la más antigua, que es la que usan las pantallas.
UPDATE "lead" l SET "is_primary" = false
	WHERE l."is_primary" AND l."archived_at" IS NULL AND EXISTS (
		SELECT 1 FROM "lead" o WHERE o."organization_id" = l."organization_id" AND o."contact_id" = l."contact_id"
			AND o."is_primary" AND o."archived_at" IS NULL AND (o."created_at", o."id") < (l."created_at", l."id")
	);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "lead_contact_primary_uq" ON "lead" ("organization_id", "contact_id") WHERE "is_primary" AND "archived_at" IS NULL;--> statement-breakpoint
-- 2. Un día de Google Ads por campaña y grupo. Con repetidos anteriores se avisa y se sigue.
DO $$ BEGIN
	CREATE UNIQUE INDEX IF NOT EXISTS "google_ads_metric_day_uq" ON "google_ads_metric" ("organization_id", "campaign_id", "ad_group_id", "date") NULLS NOT DISTINCT;
EXCEPTION WHEN unique_violation THEN RAISE NOTICE 'google_ads_metric tiene días repetidos: la regla no se creó';
END $$;--> statement-breakpoint
-- 3. Relaciones que ninguna migración declaró. Las filas que no cumplan se quedan
--    como están (NOT VALID) y la regla aplica desde ahora.
--    Sin relación a propósito: `supplier_service.material_id` (ver 0167) y
--    `project_time_entry.user_id` (las horas de quien ya no está siguen contando).
DO $$
DECLARE
	r record;
	rel text;
BEGIN
	FOR r IN SELECT * FROM (VALUES
		('email_message', 'campaign_id', 'broadcast_campaign', 'SET NULL'),
		('intel_job', 'term_id', 'intel_term', 'SET NULL'),
		('quote_item', 'organization_id', 'organization', 'CASCADE'),
		('caltodo_task', 'organization_id', 'organization', 'CASCADE'),
		('caltodo_task', 'user_id', 'user', 'CASCADE'),
		('caltodo_settings', 'organization_id', 'organization', 'CASCADE'),
		('caltodo_settings', 'user_id', 'user', 'CASCADE'),
		('product_image', 'uploaded_by', 'user', 'SET NULL'),
		('quote_event', 'actor_id', 'user', 'SET NULL'),
		('service_order', 'created_by', 'user', 'SET NULL'),
		('service_order_event', 'actor_id', 'user', 'SET NULL'),
		('project_delivery', 'created_by', 'user', 'SET NULL'),
		('project_share', 'created_by', 'user', 'SET NULL'),
		('modulo_insumos_instruction_version', 'created_by', 'user', 'SET NULL'),
		('modulo_insumos_movement', 'created_by', 'user', 'SET NULL'),
		('modulo_insumos_production', 'created_by', 'user', 'SET NULL')
	) AS t(child, col, parent, on_delete)
	LOOP
		CONTINUE WHEN to_regclass(format('%I', r.child)) IS NULL OR to_regclass(format('%I', r.parent)) IS NULL;
		CONTINUE WHEN EXISTS (
			SELECT 1 FROM pg_constraint k JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = k.conkey[1]
			WHERE k.contype = 'f' AND k.conrelid = to_regclass(format('%I', r.child)) AND k.confrelid = to_regclass(format('%I', r.parent))
				AND array_length(k.conkey, 1) = 1 AND a.attname = r.col
		);
		rel := left(format('%s_%s_rel_fk', r.child, r.col), 63);
		EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES %I(id) ON DELETE %s NOT VALID', r.child, rel, r.col, r.parent, r.on_delete);
		BEGIN
			EXECUTE format('ALTER TABLE %I VALIDATE CONSTRAINT %I', r.child, rel);
		EXCEPTION WHEN foreign_key_violation THEN
			RAISE NOTICE '% tiene filas anteriores sin su %: la relación aplica desde ahora', r.child, r.parent;
		END;
	END LOOP;
END $$;--> statement-breakpoint
-- 4. Nadie apunta a otro negocio. La relación de siempre comprueba que el registro
--    exista; esta comprueba que además sea del mismo negocio. Se revisa al cerrar la
--    transacción, después de que la relación de siempre haya vaciado o borrado lo suyo.
--    Drizzle no sabe escribir reglas aplazadas: por eso viven solo aquí.
DO $$
DECLARE
	r record;
	rel text;
BEGIN
	FOR r IN SELECT unnest(ARRAY['contact', 'pipeline_stage', 'lead', 'conversation', 'catalog_product', 'quote', 'charge', 'project', 'expediente', 'property_offer', 'rental_contract', 'supplier']) AS parent
	LOOP
		EXECUTE format('CREATE UNIQUE INDEX IF NOT EXISTS %I ON %I (organization_id, id)', r.parent || '_org_id_uq', r.parent);
	END LOOP;
	FOR r IN SELECT * FROM (VALUES
		('lead', 'contact_id', 'contact'),
		('lead', 'stage_id', 'pipeline_stage'),
		('lead_stage_event', 'lead_id', 'lead'),
		('conversation', 'contact_id', 'contact'),
		('message', 'conversation_id', 'conversation'),
		('booking', 'contact_id', 'contact'),
		('booking', 'lead_id', 'lead'),
		('project', 'contact_id', 'contact'),
		('project_task', 'project_id', 'project'),
		('project_task', 'contact_id', 'contact'),
		('property_offer', 'contact_id', 'contact'),
		('property_offer', 'property_id', 'catalog_product'),
		('property_offer_event', 'offer_id', 'property_offer'),
		('quote', 'contact_id', 'contact'),
		('quote', 'lead_id', 'lead'),
		('quote_item', 'quote_id', 'quote'),
		('quote_item', 'product_id', 'catalog_product'),
		('charge', 'contact_id', 'contact'),
		('charge', 'quote_id', 'quote'),
		('charge', 'rental_contract_id', 'rental_contract'),
		('charge', 'supplier_id', 'supplier'),
		('payment', 'charge_id', 'charge'),
		('payment', 'contact_id', 'contact'),
		('payment', 'project_id', 'project'),
		('payment', 'expediente_id', 'expediente'),
		('payment', 'supplier_id', 'supplier'),
		('expense', 'project_id', 'project'),
		('expense', 'expediente_id', 'expediente'),
		('expense', 'supplier_id', 'supplier'),
		('expediente', 'contact_id', 'contact'),
		('contact_match', 'contact_a_id', 'contact'),
		('contact_match', 'contact_b_id', 'contact'),
		('rental_contract', 'contact_id', 'contact'),
		('rental_contract', 'inventory_id', 'catalog_product'),
		('contract_document', 'contact_id', 'contact')
	) AS t(child, col, parent)
	LOOP
		rel := left(format('%s_%s_org_fk', r.child, r.col), 63);
		CONTINUE WHEN EXISTS (SELECT 1 FROM pg_constraint WHERE conname = rel AND conrelid = to_regclass(format('%I', r.child)));
		EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY (organization_id, %I) REFERENCES %I(organization_id, id) DEFERRABLE INITIALLY DEFERRED NOT VALID', r.child, rel, r.col, r.parent);
		BEGIN
			EXECUTE format('ALTER TABLE %I VALIDATE CONSTRAINT %I', r.child, rel);
		EXCEPTION WHEN foreign_key_violation THEN
			RAISE NOTICE '%.% tiene filas anteriores que no cumplen: la regla aplica desde ahora', r.child, r.col;
		END;
	END LOOP;
END $$;
