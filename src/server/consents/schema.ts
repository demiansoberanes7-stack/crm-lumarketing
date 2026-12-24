import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { schemaIsComplete } from "@/server/schema-state";

let ready: Promise<void> | null = null;

/** Keeps the consent audit readable when an older deployment missed migration 0129. */
export function ensureConsentSchema(): Promise<void> {
  if (schemaIsComplete()) return Promise.resolve();
  if (!ready) {
    ready = (async () => {
      const db = getDb();
      await db.execute(sql`
        ALTER TABLE contact
        ADD COLUMN IF NOT EXISTS wa_marketing_opt_in_by varchar(255)
        REFERENCES "user"(id) ON DELETE SET NULL
      `);
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS contact_consent_event (
          id varchar(255) PRIMARY KEY,
          organization_id varchar(255) NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
          contact_id varchar(255) NOT NULL REFERENCES contact(id) ON DELETE CASCADE,
          consent varchar(40) NOT NULL,
          action varchar(20) NOT NULL CHECK (action IN ('granted', 'revoked')),
          source varchar(120),
          recorded_by varchar(255) REFERENCES "user"(id) ON DELETE SET NULL,
          created_at timestamp NOT NULL DEFAULT now()
        )
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS contact_consent_event_org_contact_idx
        ON contact_consent_event (organization_id, contact_id, created_at)
      `);
    })().catch((error) => {
      ready = null;
      throw error;
    });
  }
  return ready;
}
