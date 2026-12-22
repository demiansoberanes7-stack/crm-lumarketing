import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";

let ready: Promise<void> | null = null;

/** Guardia idempotente para despliegues con imagen vieja; el journal manda. */
export function ensureSaasBackupSchema(): Promise<void> {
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
      await getDb().execute(sql`CREATE INDEX IF NOT EXISTS saas_backup_run_created_idx ON saas_backup_run (created_at DESC)`);
      await getDb().execute(sql`CREATE INDEX IF NOT EXISTS saas_backup_run_status_idx ON saas_backup_run (status)`);
    })();
  }
  return ready;
}
