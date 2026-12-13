CREATE TABLE IF NOT EXISTS "data_cleanup_backup" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "requested_by" varchar(255) NOT NULL,
  "scope" jsonb NOT NULL,
  "records" jsonb NOT NULL,
  "record_count" integer NOT NULL DEFAULT 0,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "expires_at" timestamp NOT NULL
);
CREATE INDEX IF NOT EXISTS "data_cleanup_backup_org_idx" ON "data_cleanup_backup" ("organization_id", "created_at");
CREATE INDEX IF NOT EXISTS "data_cleanup_backup_expiry_idx" ON "data_cleanup_backup" ("expires_at");
