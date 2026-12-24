import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { schemaIsComplete } from "@/server/schema-state";

let ready: Promise<void> | null = null;

/** Respaldo idempotente de `drizzle/0145_global_channel.sql` para bases atrasadas. */
export function ensureGlobalChannelSchema(): Promise<void> {
  if (schemaIsComplete()) return Promise.resolve();
  if (!ready) {
    ready = (async () => {
      const db = getDb();
      await db.execute(sql`CREATE TABLE IF NOT EXISTS global_channel (
          id varchar(255) PRIMARY KEY,
          organization_id varchar(255) NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
          name varchar(120) NOT NULL,
          site_url varchar(1024) NOT NULL,
          key_prefix varchar(32) NOT NULL,
          key_hash varchar(64) NOT NULL,
          password_hash varchar(255) NOT NULL,
          status varchar(16) NOT NULL DEFAULT 'activo',
          settings jsonb NOT NULL DEFAULT '{}'::jsonb,
          last_sync_at timestamp,
          last_origin varchar(255),
          last_instance_count integer NOT NULL DEFAULT 0,
          last_property_count integer NOT NULL DEFAULT 0,
          created_by varchar(255) REFERENCES "user"(id) ON DELETE SET NULL,
          revoked_at timestamp,
          created_at timestamp NOT NULL DEFAULT now(),
          updated_at timestamp NOT NULL DEFAULT now(),
          CONSTRAINT global_channel_status_check CHECK (status IN ('activo', 'pausado', 'revocado'))
        )`);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS global_channel_key_hash_uq ON global_channel (key_hash)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS global_channel_org_idx ON global_channel (organization_id, created_at)`);
      await db.execute(sql`CREATE TABLE IF NOT EXISTS global_channel_rule (
          id varchar(255) PRIMARY KEY,
          organization_id varchar(255) NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
          channel_id varchar(255) NOT NULL REFERENCES global_channel(id) ON DELETE CASCADE,
          product_id varchar(255) REFERENCES catalog_product(id) ON DELETE CASCADE,
          included boolean NOT NULL,
          updated_at timestamp NOT NULL DEFAULT now()
        )`);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS global_channel_rule_org_uq
          ON global_channel_rule (channel_id, organization_id) WHERE product_id IS NULL`);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS global_channel_rule_product_uq
          ON global_channel_rule (channel_id, product_id) WHERE product_id IS NOT NULL`);
      await db.execute(sql`CREATE TABLE IF NOT EXISTS global_channel_click (
          organization_id varchar(255) NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
          channel_id varchar(255) NOT NULL REFERENCES global_channel(id) ON DELETE CASCADE,
          product_id varchar(255) NOT NULL REFERENCES catalog_product(id) ON DELETE CASCADE,
          total integer NOT NULL DEFAULT 0,
          PRIMARY KEY (channel_id, product_id)
        )`);
      await db.execute(sql`CREATE TABLE IF NOT EXISTS global_channel_event (
          id varchar(255) PRIMARY KEY,
          organization_id varchar(255) NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
          channel_id varchar(255) NOT NULL REFERENCES global_channel(id) ON DELETE CASCADE,
          action varchar(40) NOT NULL,
          status_code integer NOT NULL DEFAULT 200,
          origin varchar(255),
          detail varchar(500) NOT NULL DEFAULT '',
          request_id varchar(128),
          actor_user_id varchar(255) REFERENCES "user"(id) ON DELETE SET NULL,
          created_at timestamp NOT NULL DEFAULT now()
        )`);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS global_channel_event_request_uq
          ON global_channel_event (channel_id, request_id) WHERE request_id IS NOT NULL`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS global_channel_event_channel_idx
          ON global_channel_event (channel_id, created_at)`);
    })().catch((error) => {
      ready = null;
      throw error;
    });
  }
  return ready;
}
