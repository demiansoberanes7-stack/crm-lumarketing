-- La moneda viaja con el dinero: cobros, ingresos y gastos dejan de suponer pesos.
-- Solo agrega columnas. Lo que ya existe toma la moneda de donde nació.
ALTER TABLE "charge" ADD COLUMN IF NOT EXISTS "currency" varchar(10) DEFAULT 'MXN' NOT NULL;--> statement-breakpoint
ALTER TABLE "payment" ADD COLUMN IF NOT EXISTS "currency" varchar(10) DEFAULT 'MXN' NOT NULL;--> statement-breakpoint
ALTER TABLE "expense" ADD COLUMN IF NOT EXISTS "currency" varchar(10) DEFAULT 'MXN' NOT NULL;--> statement-breakpoint
-- Un cobro que no nació de una cotización también puede ser de un proyecto.
ALTER TABLE "charge" ADD COLUMN IF NOT EXISTS "project_id" varchar(255) REFERENCES "project"("id") ON DELETE SET NULL;--> statement-breakpoint
UPDATE "charge" c SET "currency" = q."currency" FROM "quote" q WHERE q."id" = c."quote_id" AND q."organization_id" = c."organization_id" AND q."currency" <> c."currency";--> statement-breakpoint
UPDATE "charge" c SET "currency" = r."currency" FROM "rental_contract" r WHERE r."id" = c."rental_contract_id" AND r."organization_id" = c."organization_id" AND r."currency" <> c."currency";--> statement-breakpoint
UPDATE "payment" p SET "currency" = c."currency" FROM "charge" c WHERE c."id" = p."charge_id" AND c."organization_id" = p."organization_id" AND c."currency" <> p."currency";--> statement-breakpoint
UPDATE "expense" e SET "currency" = d."currency" FROM "company_debt_payment" p JOIN "company_debt" d ON d."id" = p."debt_id" WHERE p."expense_id" = e."id" AND d."organization_id" = e."organization_id" AND d."currency" <> e."currency";--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "charge_org_project_idx" ON "charge" ("organization_id", "project_id") WHERE "project_id" IS NOT NULL;--> statement-breakpoint
DO $$ BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'charge_project_id_org_fk') THEN
		ALTER TABLE "charge" ADD CONSTRAINT "charge_project_id_org_fk" FOREIGN KEY ("organization_id", "project_id") REFERENCES "project"("organization_id", "id") DEFERRABLE INITIALLY DEFERRED;
	END IF;
END $$;
