-- Un proveedor puede ir donde va un contacto (citas, proyectos, tareas, créditos y pagos); las tareas estrenan contacto.
ALTER TABLE "project_task" ADD COLUMN IF NOT EXISTS "contact_id" varchar(255);
--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN IF NOT EXISTS "supplier_id" varchar(255);
--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN IF NOT EXISTS "supplier_id" varchar(255);
--> statement-breakpoint
ALTER TABLE "project_task" ADD COLUMN IF NOT EXISTS "supplier_id" varchar(255);
--> statement-breakpoint
ALTER TABLE "rental_contract" ADD COLUMN IF NOT EXISTS "supplier_id" varchar(255);
--> statement-breakpoint
ALTER TABLE "charge" ADD COLUMN IF NOT EXISTS "supplier_id" varchar(255);
--> statement-breakpoint
ALTER TABLE "payment" ADD COLUMN IF NOT EXISTS "supplier_id" varchar(255);
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "project_task" ADD CONSTRAINT "project_task_contact_id_contact_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contact"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "booking" ADD CONSTRAINT "booking_supplier_id_supplier_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."supplier"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "project" ADD CONSTRAINT "project_supplier_id_supplier_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."supplier"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "project_task" ADD CONSTRAINT "project_task_supplier_id_supplier_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."supplier"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "rental_contract" ADD CONSTRAINT "rental_contract_supplier_id_supplier_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."supplier"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "charge" ADD CONSTRAINT "charge_supplier_id_supplier_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."supplier"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "payment" ADD CONSTRAINT "payment_supplier_id_supplier_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."supplier"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
