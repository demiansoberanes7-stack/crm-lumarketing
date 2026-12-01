-- Lumark Connect — integraciones con sitios WordPress externos
-- El CRM conserva la autoridad: credenciales hasheadas, permisos por
-- integración, eventos idempotentes y bitácora de solicitudes.

CREATE TABLE IF NOT EXISTS "connect_integration" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "public_id" varchar(64) NOT NULL UNIQUE,
  "name" varchar(200) NOT NULL,
  "site_url" varchar(1024) NOT NULL,
  "environment" varchar(20) NOT NULL DEFAULT 'produccion',
  "description" text,
  "permissions" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "public_fields" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "publish_rules" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "webhook_url" varchar(1024),
  "webhook_secret_cipher" text,
  "webhook_secret_iv" varchar(255),
  "webhook_secret_tag" varchar(255),
  "webhook_events" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "status" varchar(20) NOT NULL DEFAULT 'activa',
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now(),
  "last_sync_at" timestamp
);
CREATE UNIQUE INDEX IF NOT EXISTS "connect_integration_org_public_uq"
  ON "connect_integration" ("organization_id", "public_id");
CREATE INDEX IF NOT EXISTS "connect_integration_org_idx"
  ON "connect_integration" ("organization_id");

CREATE TABLE IF NOT EXISTS "connect_api_key" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "integration_id" varchar(255) NOT NULL REFERENCES "connect_integration"("id") ON DELETE CASCADE,
  "key_prefix" varchar(32) NOT NULL,
  "key_hash" varchar(64) NOT NULL UNIQUE,
  "secret_hash" varchar(64),
  "name" varchar(120) NOT NULL DEFAULT 'Principal',
  "permissions" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "expires_at" timestamp,
  "revoked_at" timestamp,
  "last_used_at" timestamp,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "connect_api_key_hash_idx" ON "connect_api_key" ("key_hash");
CREATE INDEX IF NOT EXISTS "connect_api_key_integration_idx" ON "connect_api_key" ("integration_id");

CREATE TABLE IF NOT EXISTS "connect_event" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "integration_id" varchar(255) NOT NULL REFERENCES "connect_integration"("id") ON DELETE CASCADE,
  "event_type" varchar(100) NOT NULL,
  "idempotency_key" varchar(128) NOT NULL,
  "payload" jsonb NOT NULL,
  "status" varchar(20) NOT NULL DEFAULT 'pendiente',
  "attempts" integer NOT NULL DEFAULT 0,
  "last_status_code" integer,
  "last_error" text,
  "next_retry_at" timestamp,
  "delivered_at" timestamp,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "connect_event_dedup_uq"
  ON "connect_event" ("integration_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "connect_event_integration_idx"
  ON "connect_event" ("integration_id", "created_at");
CREATE INDEX IF NOT EXISTS "connect_event_status_idx"
  ON "connect_event" ("status", "next_retry_at");

CREATE TABLE IF NOT EXISTS "connect_audit" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "integration_id" varchar(255),
  "method" varchar(12) NOT NULL,
  "endpoint" varchar(255) NOT NULL,
  "status_code" integer NOT NULL,
  "permission" varchar(80),
  "duration_ms" integer NOT NULL DEFAULT 0,
  "detail" varchar(500),
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "connect_audit_org_created_idx"
  ON "connect_audit" ("organization_id", "created_at");
CREATE INDEX IF NOT EXISTS "connect_audit_integration_idx"
  ON "connect_audit" ("integration_id", "created_at");
