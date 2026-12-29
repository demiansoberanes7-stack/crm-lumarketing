-- Cierre marcado a mano en la ficha. Ser cliente no significa que ya hubo un cierre: nadie queda marcado de antemano.
ALTER TABLE "contact" ADD COLUMN IF NOT EXISTS "closed_at" timestamp;--> statement-breakpoint
ALTER TABLE "contact" ADD COLUMN IF NOT EXISTS "closed_by" varchar(255) REFERENCES "user"("id") ON DELETE set null;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "contact_org_closed_idx" ON "contact" ("organization_id", "closed_at") WHERE "closed_at" IS NOT NULL;
