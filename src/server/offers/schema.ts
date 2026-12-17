import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";

let ready: Promise<void> | null = null;

export function ensurePropertyOffersSchema(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      const db = getDb() as ReturnType<typeof getDb> & { execute?: (query: ReturnType<typeof sql>) => Promise<unknown> };
      if (typeof db.execute !== "function") return;
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS property_offer (
          id varchar(255) PRIMARY KEY NOT NULL,
          organization_id varchar(255) NOT NULL,
          code varchar(40) NOT NULL,
          contact_id varchar(255) NOT NULL,
          property_id varchar(255) NOT NULL,
          advisor_user_id varchar(255),
          status varchar(20) NOT NULL DEFAULT 'negociacion',
          currency varchar(10) NOT NULL DEFAULT 'MXN',
          asking_price_cents integer NOT NULL,
          current_amount_cents integer NOT NULL,
          notes text,
          created_by varchar(255),
          created_at timestamp NOT NULL DEFAULT now(),
          updated_at timestamp NOT NULL DEFAULT now()
        )
      `);
      await db.execute(sql`
        CREATE UNIQUE INDEX IF NOT EXISTS property_offer_org_code_uq ON property_offer (organization_id, code)
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS property_offer_org_updated_idx ON property_offer (organization_id, updated_at)
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS property_offer_contact_idx ON property_offer (organization_id, contact_id)
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS property_offer_property_idx ON property_offer (organization_id, property_id)
      `);
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS property_offer_event (
          id varchar(255) PRIMARY KEY NOT NULL,
          organization_id varchar(255) NOT NULL,
          offer_id varchar(255) NOT NULL,
          kind varchar(24) NOT NULL,
          amount_cents integer,
          message text,
          actor_user_id varchar(255),
          created_at timestamp NOT NULL DEFAULT now()
        )
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS property_offer_event_org_offer_created_idx ON property_offer_event (organization_id, offer_id, created_at)
      `);
      await db.execute(sql`
        ALTER TABLE property_offer ADD COLUMN IF NOT EXISTS closed_price_cents integer
      `);
      await db.execute(sql`
        ALTER TABLE property_offer ADD COLUMN IF NOT EXISTS closed_at timestamp
      `);
      await db.execute(sql`
        ALTER TABLE catalog_product ADD COLUMN IF NOT EXISTS zone varchar(255)
      `);
      await db.execute(sql`
        ALTER TABLE catalog_product ADD COLUMN IF NOT EXISTS surface_m2 integer
      `);
      await db.execute(sql`
        ALTER TABLE catalog_product ADD COLUMN IF NOT EXISTS operation varchar(20)
      `);
    })().catch((error) => {
      ready = null;
      throw error;
    });
  }
  return ready;
}
