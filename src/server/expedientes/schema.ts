import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { schemaIsComplete } from "@/server/schema-state";

/** Repara despliegues con las tablas de expedientes aún sin migrar (0095/0096). */
let ready: Promise<void> | null = null;

export function ensureExpedientesSchema(): Promise<void> {
  if (schemaIsComplete()) return Promise.resolve();
  if (!ready) {
    ready = (async () => {
      const db = getDb() as ReturnType<typeof getDb> & {
        execute?: (query: ReturnType<typeof sql>) => Promise<unknown>;
      };
      if (typeof db.execute !== "function") return;

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS expediente (
          id varchar(255) PRIMARY KEY NOT NULL,
          organization_id varchar(255) NOT NULL,
          title varchar(255) NOT NULL,
          status varchar(20) NOT NULL DEFAULT 'abierto',
          created_by varchar(255),
          assigned_user_id varchar(255),
          created_at timestamp NOT NULL DEFAULT now()
        )
      `);
      await db.execute(sql`ALTER TABLE expediente ADD COLUMN IF NOT EXISTS assigned_user_id varchar(255)`);
      await db.execute(sql`ALTER TABLE expediente ADD COLUMN IF NOT EXISTS expected_gain_cents bigint`);
      await db.execute(sql`ALTER TABLE expediente ADD COLUMN IF NOT EXISTS contact_id varchar(255)`);
      await db.execute(sql`ALTER TABLE expediente ADD COLUMN IF NOT EXISTS closed_at timestamp`);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS expediente_org_idx ON expediente (organization_id)
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS expediente_org_assigned_user_idx ON expediente (organization_id, assigned_user_id)`);
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS expediente_documento (
          id varchar(255) PRIMARY KEY NOT NULL,
          organization_id varchar(255) NOT NULL,
          scope varchar(20) NOT NULL,
          owner_id varchar(255) NOT NULL,
          folder varchar(80) NOT NULL,
          name varchar(255) NOT NULL,
          storage_path varchar(512) NOT NULL,
          bytes integer NOT NULL,
          mime_type varchar(32) NOT NULL DEFAULT 'application/pdf',
          uploaded_by varchar(255),
          created_at timestamp NOT NULL DEFAULT now()
        )
      `);
      await db.execute(sql`ALTER TABLE expediente_documento ALTER COLUMN folder TYPE varchar(500)`);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS expediente_documento_org_idx ON expediente_documento (organization_id)
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS expediente_documento_owner_idx ON expediente_documento (organization_id, scope, owner_id)
      `);
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS expediente_folder (
          id varchar(255) PRIMARY KEY NOT NULL,
          organization_id varchar(255) NOT NULL,
          scope varchar(20) NOT NULL,
          owner_id varchar(255) NOT NULL,
          name varchar(80) NOT NULL,
          path varchar(500) NOT NULL,
          parent_path varchar(500),
          created_by varchar(255),
          created_at timestamp NOT NULL DEFAULT now()
        )
      `);
      await db.execute(sql`
        CREATE UNIQUE INDEX IF NOT EXISTS expediente_folder_path_uq ON expediente_folder (organization_id, scope, owner_id, path)
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS expediente_folder_owner_idx ON expediente_folder (organization_id, scope, owner_id)
      `);
    })().catch((error) => {
      ready = null;
      throw error;
    });
  }
  return ready;
}
