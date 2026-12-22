-- WordPress Connect — sesión individual por usuario del CRM
-- El CRM emite un token opaco ligado a un usuario, una integración y una
-- organización. WordPress nunca recibe ni guarda contraseñas del CRM.

CREATE TABLE IF NOT EXISTS "connect_user_token" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "integration_id" varchar(255) NOT NULL REFERENCES "connect_integration"("id") ON DELETE CASCADE,
  "user_id" varchar(255) NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "token_hash" varchar(64) NOT NULL UNIQUE,
  "expires_at" timestamp NOT NULL,
  "revoked_at" timestamp,
  "last_used_at" timestamp,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "connect_user_token_hash_idx" ON "connect_user_token" ("token_hash");
CREATE INDEX IF NOT EXISTS "connect_user_token_integration_user_idx"
  ON "connect_user_token" ("integration_id", "user_id");
