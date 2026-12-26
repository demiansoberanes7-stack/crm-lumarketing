-- Archivar correos en el CRM. No se borra nada, ni aquí ni en el servidor de correo.
ALTER TABLE "email_message" ADD COLUMN IF NOT EXISTS "archived_at" timestamp;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "email_message_inbox_idx" ON "email_message" ("organization_id","account_id","created_at" DESC) WHERE "archived_at" IS NULL;
