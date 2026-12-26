-- Registro de actividad. Sin llaves foráneas: sobrevive al borrado de lo que describe.
CREATE TABLE IF NOT EXISTS "audit_event" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL,
  "actor_user_id" varchar(255) NOT NULL,
  "actor_name" varchar(255) NOT NULL,
  "actor_role" varchar(32) NOT NULL,
  "module" varchar(40) NOT NULL,
  "action" varchar(20) NOT NULL,
  "record_id" varchar(255),
  "record_label" varchar(255),
  "changes" jsonb,
  "detail" varchar(255),
  "ip_address" varchar(45),
  "user_agent" varchar(512),
  "created_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "audit_event_org_created_idx" ON "audit_event" ("organization_id","created_at" DESC);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "audit_event_org_actor_idx" ON "audit_event" ("organization_id","actor_user_id","created_at" DESC);--> statement-breakpoint
-- Lo escrito no se corrige: la propia base rechaza cualquier cambio.
CREATE OR REPLACE FUNCTION audit_event_is_final() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_event no se puede modificar';
END $$;--> statement-breakpoint
DROP TRIGGER IF EXISTS audit_event_final ON "audit_event";--> statement-breakpoint
CREATE TRIGGER audit_event_final BEFORE UPDATE ON "audit_event" FOR EACH ROW EXECUTE FUNCTION audit_event_is_final();
