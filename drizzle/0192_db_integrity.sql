-- Integridad y aislamiento. Solo agrega: ni una fila ni una columna cambian.
--
-- Diez tablas de instalaciones anteriores se crearon por los respaldos de
-- arranque, sin las relaciones que las migraciones sí declaran. Aquí se agrega
-- la que falte. Si ya existe una fila que no cumple, la regla queda puesta para
-- lo nuevo (NOT VALID) y no detiene el arranque.
DO $$
DECLARE
	r record;
	rel text;
BEGIN
	FOR r IN SELECT * FROM (VALUES
		('expediente', 'organization_id', 'organization', 'CASCADE'),
		('expediente', 'created_by', 'user', 'SET NULL'),
		('expediente', 'assigned_user_id', 'user', 'SET NULL'),
		('expediente_documento', 'organization_id', 'organization', 'CASCADE'),
		('expediente_documento', 'uploaded_by', 'user', 'SET NULL'),
		('expediente_folder', 'organization_id', 'organization', 'CASCADE'),
		('expediente_folder', 'created_by', 'user', 'SET NULL'),
		('rental_contract', 'organization_id', 'organization', 'CASCADE'),
		('rental_contract', 'inventory_id', 'catalog_product', 'SET NULL'),
		('rental_contract', 'contact_id', 'contact', 'SET NULL'),
		('rental_contract', 'created_by', 'user', 'SET NULL'),
		('rental_contract', 'assigned_user_id', 'user', 'SET NULL'),
		('charge', 'rental_contract_id', 'rental_contract', 'SET NULL'),
		('property_offer', 'organization_id', 'organization', 'CASCADE'),
		('property_offer', 'contact_id', 'contact', 'CASCADE'),
		('property_offer', 'property_id', 'catalog_product', 'RESTRICT'),
		('property_offer', 'advisor_user_id', 'user', 'SET NULL'),
		('property_offer', 'created_by', 'user', 'SET NULL'),
		('property_offer_event', 'organization_id', 'organization', 'CASCADE'),
		('property_offer_event', 'offer_id', 'property_offer', 'CASCADE'),
		('property_offer_event', 'actor_user_id', 'user', 'SET NULL'),
		-- Estas no las tenía ninguna instalación (`supplier_service.material_id` va suelta a propósito: ver 0167).
		('catalog_product', 'supplier_id', 'supplier', 'SET NULL'),
		('project_survey', 'responsible_user_id', 'user', 'SET NULL')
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

	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'catalog_product'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%tipo%') THEN
		ALTER TABLE "catalog_product" ADD CONSTRAINT "catalog_product_tipo_check" CHECK ("tipo" IN ('producto', 'inmueble')) NOT VALID;
		BEGIN
			ALTER TABLE "catalog_product" VALIDATE CONSTRAINT "catalog_product_tipo_check";
		EXCEPTION WHEN check_violation THEN NULL;
		END;
	END IF;
END $$;
--> statement-breakpoint
-- Segunda cerradura entre internet y los datos. El CRM entra como dueño de sus
-- tablas y no le afecta; cualquier otra puerta (la API pública de Supabase, una
-- llave filtrada con un rol sin permisos especiales) no ve una sola fila aunque
-- alguien le diera permiso de lectura por error. El aislamiento entre negocios
-- sigue siendo de la aplicación: `scoped()` en cada consulta.
DO $$
DECLARE
	t record;
BEGIN
	FOR t IN SELECT c.relname FROM pg_class c JOIN pg_roles o ON o.oid = c.relowner
		WHERE c.relkind = 'r' AND c.relnamespace = current_schema()::regnamespace AND o.rolname = current_user AND NOT c.relrowsecurity
	LOOP
		EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t.relname);
	END LOOP;
END $$;
