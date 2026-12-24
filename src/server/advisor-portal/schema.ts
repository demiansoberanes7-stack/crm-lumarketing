import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { schemaIsComplete } from "@/server/schema-state";

let ready: Promise<void> | null = null;

export function ensureAdvisorPortalSchema(): Promise<void> {
  if (schemaIsComplete()) return Promise.resolve();
  if (!ready) {
    ready = (async () => {
      const db = getDb() as ReturnType<typeof getDb> & {
        execute?: (query: ReturnType<typeof sql>) => Promise<unknown>;
      };
      if (typeof db.execute !== "function") return;
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS advisor_portal (
          id varchar(255) PRIMARY KEY,
          organization_id varchar(255) NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
          user_id varchar(255) NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
          slug varchar(80) NOT NULL,
          enabled boolean NOT NULL DEFAULT false,
          headline varchar(120) NOT NULL DEFAULT 'Propiedades seleccionadas para ti',
          subtitle varchar(240) NOT NULL DEFAULT 'Encuentra tu próximo hogar',
          description text NOT NULL DEFAULT '',
          photo_path varchar(255),
          logo_path varchar(255),
          website_origin varchar(255),
          web_link_token_hash varchar(64),
          web_link_token_prefix varchar(16),
          whatsapp_number varchar(24) NOT NULL DEFAULT '',
          whatsapp_message varchar(300) NOT NULL DEFAULT 'Hola, me interesa {producto} ({codigo}).',
          show_properties boolean NOT NULL DEFAULT true,
          show_products boolean NOT NULL DEFAULT false,
          created_at timestamp NOT NULL DEFAULT now(),
          updated_at timestamp NOT NULL DEFAULT now(),
          CONSTRAINT advisor_portal_org_user_uq UNIQUE (organization_id, user_id),
          CONSTRAINT advisor_portal_org_slug_uq UNIQUE (organization_id, slug)
        )
      `);
      await db.execute(sql`ALTER TABLE advisor_portal ADD COLUMN IF NOT EXISTS website_origin varchar(255)`);
      await db.execute(sql`ALTER TABLE advisor_portal ADD COLUMN IF NOT EXISTS web_link_token_hash varchar(64)`);
      await db.execute(sql`ALTER TABLE advisor_portal ADD COLUMN IF NOT EXISTS web_link_token_prefix varchar(16)`);
      await db.execute(sql`ALTER TABLE advisor_portal ADD COLUMN IF NOT EXISTS display_name varchar(120)`);
      await db.execute(sql`ALTER TABLE advisor_portal ADD COLUMN IF NOT EXISTS role_title varchar(120)`);
      await db.execute(sql`ALTER TABLE advisor_portal ADD COLUMN IF NOT EXISTS public_email varchar(255)`);
      await db.execute(sql`ALTER TABLE advisor_portal ADD COLUMN IF NOT EXISTS phone varchar(64)`);
      await db.execute(sql`ALTER TABLE advisor_portal ADD COLUMN IF NOT EXISTS bio text`);
      await db.execute(sql`ALTER TABLE advisor_portal ADD COLUMN IF NOT EXISTS visit_address varchar(255)`);
      await db.execute(sql`ALTER TABLE advisor_portal ADD COLUMN IF NOT EXISTS social_links jsonb NOT NULL DEFAULT '{}'::jsonb`);
      await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS advisor_portal_web_link_token_hash_uq ON advisor_portal (web_link_token_hash)`);
    })().catch((error) => {
      ready = null;
      throw error;
    });
  }
  return ready;
}
