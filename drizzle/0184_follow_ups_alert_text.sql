-- Texto propio en cada regla de aviso y mensajes de seguimiento del asistente e ingreso de una negociación. Solo agrega.
ALTER TABLE "alert_rule" ADD COLUMN IF NOT EXISTS "title_text" varchar(120);
--> statement-breakpoint
ALTER TABLE "alert_rule" ADD COLUMN IF NOT EXISTS "body_text" varchar(300);
--> statement-breakpoint
ALTER TABLE "agent_profile" ADD COLUMN IF NOT EXISTS "follow_ups" jsonb DEFAULT '[]'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "payment" ADD COLUMN IF NOT EXISTS "expediente_id" varchar(255) REFERENCES "expediente"("id") ON DELETE SET NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "payment_expediente_uq" ON "payment" ("expediente_id");
