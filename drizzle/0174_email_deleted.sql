-- Huella de los correos eliminados del CRM, para que la sincronización no los vuelva a bajar.
CREATE TABLE IF NOT EXISTS "email_deleted" (
  "account_id" varchar(255) NOT NULL REFERENCES "email_account"("id") ON DELETE cascade,
  "message_hash" varchar(64) NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE cascade,
  "deleted_at" timestamp DEFAULT now() NOT NULL,
  PRIMARY KEY ("account_id","message_hash")
);
