-- Servidor MCP para cualquier asistente: tokens personales, renovación de accesos
-- y claves para no repetir un envío. Solo agrega tablas.
-- Para regresar: DROP TABLE "mcp_sent_message", "mcp_refresh_token", "mcp_personal_token";
SET CONSTRAINTS ALL IMMEDIATE;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "mcp_personal_token" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
  "user_id" varchar(255) NOT NULL REFERENCES "user"("id") ON DELETE cascade,
  "name" varchar(80) NOT NULL,
  "token_hash" varchar(64) NOT NULL UNIQUE,
  "token_prefix" varchar(24) NOT NULL,
  "scopes" text NOT NULL,
  "expires_at" timestamp,
  "last_used_at" timestamp,
  "revoked_at" timestamp,
  "created_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "mcp_personal_token_owner_idx" ON "mcp_personal_token" ("organization_id", "user_id", "created_at");--> statement-breakpoint
ALTER TABLE "mcp_personal_token" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "mcp_refresh_token" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
  "user_id" varchar(255) NOT NULL REFERENCES "user"("id") ON DELETE cascade,
  "client_id" text NOT NULL,
  "client_name" text,
  "token_hash" varchar(64) NOT NULL UNIQUE,
  "resource" text NOT NULL,
  "scopes" text NOT NULL,
  "expires_at" timestamp NOT NULL,
  "used_at" timestamp,
  "created_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "mcp_refresh_token_owner_idx" ON "mcp_refresh_token" ("organization_id", "user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "mcp_refresh_token_expiry_idx" ON "mcp_refresh_token" ("expires_at");--> statement-breakpoint
ALTER TABLE "mcp_refresh_token" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "mcp_sent_message" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
  "user_id" varchar(255) NOT NULL REFERENCES "user"("id") ON DELETE cascade,
  "client_id" text NOT NULL,
  "idempotency_key" varchar(128) NOT NULL,
  "conversation_id" varchar(255) NOT NULL,
  "content_hash" varchar(64) NOT NULL,
  "status" varchar(16) NOT NULL,
  "message_id" varchar(255),
  "created_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "mcp_sent_message_status_check" CHECK ("status" IN ('sending', 'sent', 'unknown'))
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "mcp_sent_message_key_uq" ON "mcp_sent_message" ("organization_id", "user_id", "idempotency_key");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "mcp_sent_message_message_idx" ON "mcp_sent_message" ("organization_id", "message_id");--> statement-breakpoint
ALTER TABLE "mcp_sent_message" ENABLE ROW LEVEL SECURITY;
