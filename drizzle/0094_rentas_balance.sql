-- 0094 — rentas conectadas a la cobranza
--
-- Cada contrato genera cargos mensuales en `charge`. Cuando se paga uno de esos
-- cargos, el pago existente entra al balance sin lógica paralela.

CREATE TABLE IF NOT EXISTS "rental_contract" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL,
  "inventory_id" varchar(255),
  "contact_id" varchar(255),
  "tenant_name" varchar(255) NOT NULL,
  "monthly_rent" integer NOT NULL,
  "deposit" integer NOT NULL DEFAULT 0,
  "currency" varchar(10) NOT NULL DEFAULT 'MXN',
  "start_date" date NOT NULL,
  "end_date" date NOT NULL,
  "payment_day" integer NOT NULL DEFAULT 1,
  "status" varchar(20) NOT NULL DEFAULT 'vigente',
  "notes" text,
  "created_by" varchar(255),
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "rental_contract" ADD CONSTRAINT "rental_contract_org_fk"
    FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "rental_contract" ADD CONSTRAINT "rental_contract_inventory_fk"
    FOREIGN KEY ("inventory_id") REFERENCES "public"."catalog_product"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "rental_contract" ADD CONSTRAINT "rental_contract_contact_fk"
    FOREIGN KEY ("contact_id") REFERENCES "public"."contact"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "rental_contract" ADD CONSTRAINT "rental_contract_created_by_fk"
    FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "rental_contract_org_idx" ON "rental_contract" ("organization_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "rental_contract_org_status_idx" ON "rental_contract" ("organization_id", "status");
--> statement-breakpoint
ALTER TABLE "charge" ADD COLUMN IF NOT EXISTS "rental_contract_id" varchar(255);
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "charge" ADD CONSTRAINT "charge_rental_contract_fk"
    FOREIGN KEY ("rental_contract_id") REFERENCES "public"."rental_contract"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "charge_rental_contract_idx" ON "charge" ("rental_contract_id");
