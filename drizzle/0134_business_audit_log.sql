-- Auditoría empresarial reutilizable.
-- Registra actor (usuario/agente/sistema), acción, recurso, resultado y
-- correlación. Los metadatos se sanean en la aplicación: nunca se guardan
-- contraseñas, tokens ni credenciales completas.

CREATE TABLE IF NOT EXISTS "business_audit_log" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL,
  "actor_type" varchar(20) DEFAULT 'system' NOT NULL,
  "actor_user_id" varchar(255),
  "actor_label" varchar(255),
  "action" varchar(120) NOT NULL,
  "resource_type" varchar(60) NOT NULL,
  "resource_id" varchar(255),
  "result" varchar(20) DEFAULT 'success' NOT NULL,
  "correlation_id" varchar(255),
  "metadata" jsonb,
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "business_audit_log" ADD CONSTRAINT "business_audit_log_organization_id_organization_id_fk"
    FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "business_audit_log" ADD CONSTRAINT "business_audit_log_actor_user_id_user_id_fk"
    FOREIGN KEY ("actor_user_id") REFERENCES "public"."user"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "business_audit_log_org_created_idx" ON "business_audit_log" ("organization_id","created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "business_audit_log_org_resource_idx" ON "business_audit_log" ("organization_id","resource_type","resource_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "business_audit_log_correlation_idx" ON "business_audit_log" ("correlation_id");
