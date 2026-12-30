-- Las fotos guardan quién las subió. Si esa cuenta ya no existe queda vacío, que es
-- lo que la llave habría hecho al borrarla; así la llave se puede validar.
UPDATE "product_image" p SET "uploaded_by" = NULL
WHERE p."uploaded_by" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "user" u WHERE u."id" = p."uploaded_by");--> statement-breakpoint
DO $$
DECLARE r record;
BEGIN
	FOR r IN SELECT conname FROM pg_constraint
		WHERE conrelid = 'product_image'::regclass AND contype = 'f' AND NOT convalidated
	LOOP
		EXECUTE format('ALTER TABLE "product_image" VALIDATE CONSTRAINT %I', r.conname);
	END LOOP;
END $$;--> statement-breakpoint
-- La función que protege el registro de actividad no busca nada en otros esquemas.
ALTER FUNCTION audit_event_is_final() SET search_path = '';
