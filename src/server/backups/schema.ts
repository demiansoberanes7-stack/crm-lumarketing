import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { schemaIsComplete } from "@/server/schema-state";

let ready: Promise<void> | null = null;

/** Guardia idempotente para despliegues con imagen vieja; el journal manda. */
export function ensureSaasBackupSchema(): Promise<void> {
  if (schemaIsComplete()) return Promise.resolve();
  if (!ready) {
    ready = (async () => {
      await getDb().execute(sql`
        CREATE TABLE IF NOT EXISTS saas_backup_config (
          id varchar(255) PRIMARY KEY,
          owner_user_id varchar(255) NOT NULL REFERENCES "user"(id) ON DELETE RESTRICT,
          service_account_cipher text NOT NULL,
          service_account_iv varchar(32) NOT NULL,
          service_account_tag varchar(32) NOT NULL,
          drive_folder_id varchar(255) NOT NULL,
          spreadsheet_id varchar(255) NOT NULL,
          staging_database_cipher text NOT NULL,
          staging_database_iv varchar(32) NOT NULL,
          staging_database_tag varchar(32) NOT NULL,
          retention_days integer NOT NULL DEFAULT 30,
          enabled boolean NOT NULL DEFAULT false,
          last_daily_at timestamp,
          created_at timestamp NOT NULL DEFAULT now(),
          updated_at timestamp NOT NULL DEFAULT now()
        )
      `);
      await getDb().execute(sql`
        CREATE TABLE IF NOT EXISTS saas_backup_run (
          id varchar(255) PRIMARY KEY,
          kind varchar(16) NOT NULL,
          status varchar(20) NOT NULL,
          sha256 varchar(64),
          plaintext_bytes bigint,
          ciphertext_bytes bigint,
          drive_file_id varchar(255),
          drive_web_view_link text,
          sheet_row integer,
          verified_at timestamp,
          restore_tested_at timestamp,
          failure_code varchar(64),
          failure_message text,
          actor_user_id varchar(255),
          started_at timestamp NOT NULL DEFAULT now(),
          finished_at timestamp,
          created_at timestamp NOT NULL DEFAULT now()
        )
      `);
      await getDb().execute(sql`
        CREATE TABLE IF NOT EXISTS saas_backup_job (
          id varchar(255) PRIMARY KEY,
          kind varchar(20) NOT NULL,
          status varchar(20) NOT NULL DEFAULT 'queued',
          backup_run_id varchar(255) REFERENCES saas_backup_run(id) ON DELETE SET NULL,
          idempotency_key varchar(120),
          active_key varchar(160),
          actor_user_id varchar(255) NOT NULL,
          stage varchar(40) NOT NULL DEFAULT 'queued',
          progress integer NOT NULL DEFAULT 0,
          result jsonb,
          failure_code varchar(64),
          failure_message text,
          attempts integer NOT NULL DEFAULT 0,
          heartbeat_at timestamp,
          started_at timestamp,
          finished_at timestamp,
          created_at timestamp NOT NULL DEFAULT now(),
          updated_at timestamp NOT NULL DEFAULT now()
        )
      `);
      await getDb().execute(sql`CREATE INDEX IF NOT EXISTS saas_backup_run_created_idx ON saas_backup_run (created_at DESC)`);
      await getDb().execute(sql`CREATE INDEX IF NOT EXISTS saas_backup_run_status_idx ON saas_backup_run (status)`);
      await getDb().execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS saas_backup_job_idempotency_uq ON saas_backup_job (idempotency_key) WHERE idempotency_key IS NOT NULL`);
      await getDb().execute(sql`ALTER TABLE saas_backup_job ADD COLUMN IF NOT EXISTS active_key varchar(160)`);
      await getDb().execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS saas_backup_job_active_uq ON saas_backup_job (active_key) WHERE active_key IS NOT NULL`);
      await getDb().execute(sql`CREATE INDEX IF NOT EXISTS saas_backup_job_queue_idx ON saas_backup_job (status, created_at)`);
      await getDb().execute(sql`
        ALTER TABLE saas_backup_config
          ALTER COLUMN service_account_cipher DROP NOT NULL,
          ALTER COLUMN service_account_iv DROP NOT NULL,
          ALTER COLUMN service_account_tag DROP NOT NULL,
          ALTER COLUMN staging_database_cipher DROP NOT NULL,
          ALTER COLUMN staging_database_iv DROP NOT NULL,
          ALTER COLUMN staging_database_tag DROP NOT NULL,
          ADD COLUMN IF NOT EXISTS oauth_client_id varchar(255),
          ADD COLUMN IF NOT EXISTS oauth_client_secret text,
          ADD COLUMN IF NOT EXISTS oauth_refresh_token text,
          ADD COLUMN IF NOT EXISTS external_runner_at timestamp
      `);
    })();
  }
  return ready;
}
