-- Balance por expediente: ganancia capturada y gastos ligados.
-- El gasto sigue siendo una sola fila de Contabilidad; borrar el expediente no lo borra.
ALTER TABLE "expediente" ADD COLUMN IF NOT EXISTS "expected_gain_cents" bigint;
--> statement-breakpoint
ALTER TABLE "expense" ADD COLUMN IF NOT EXISTS "expediente_id" varchar(255);
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "expense" ADD CONSTRAINT "expense_expediente_id_expediente_id_fk" FOREIGN KEY ("expediente_id") REFERENCES "public"."expediente"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "expense_org_expediente_idx" ON "expense" USING btree ("organization_id","expediente_id");
