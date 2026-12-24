import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { schemaIsComplete } from "@/server/schema-state";

/**
 * Small idempotent fallback for the schema columns used by the main read
 * screens. The container migrator remains authoritative; this prevents an old
 * database image/ledger from turning contacts, inbox, pipeline, or task reads
 * into a blank error state while the additive columns are reconciled.
 */
let ready: Promise<void> | null = null;

export function ensureReadSchema(): Promise<void> {
  if (schemaIsComplete()) return Promise.resolve();
  if (!ready) {
    ready = (async () => {
      const db = getDb() as ReturnType<typeof getDb> & {
        execute?: (query: ReturnType<typeof sql>) => Promise<unknown>;
      };
      if (typeof db.execute !== "function") return;

      await db.execute(sql`ALTER TABLE contact ADD COLUMN IF NOT EXISTS customer_since timestamp`);
      await db.execute(sql`ALTER TABLE contact ADD COLUMN IF NOT EXISTS archived_at timestamp`);
      await db.execute(sql`ALTER TABLE contact ADD COLUMN IF NOT EXISTS contact_type varchar(20) NOT NULL DEFAULT 'prospecto'`);
      await db.execute(sql`ALTER TABLE contact ADD COLUMN IF NOT EXISTS customer_status varchar(20)`);
      await db.execute(sql`ALTER TABLE contact ADD COLUMN IF NOT EXISTS is_draft boolean NOT NULL DEFAULT false`);
      await db.execute(sql`ALTER TABLE contact ADD COLUMN IF NOT EXISTS commission_rate_bps integer`);
      await db.execute(sql`ALTER TABLE contact ADD COLUMN IF NOT EXISTS rfc varchar(20)`);
      await db.execute(sql`ALTER TABLE contact ADD COLUMN IF NOT EXISTS address text`);
      await db.execute(sql`ALTER TABLE contact ADD COLUMN IF NOT EXISTS birth_date varchar(20)`);
      await db.execute(sql`ALTER TABLE contact ADD COLUMN IF NOT EXISTS birth_place varchar(120)`);
      await db.execute(sql`ALTER TABLE contact ADD COLUMN IF NOT EXISTS occupation varchar(120)`);
      await db.execute(sql`ALTER TABLE contact ADD COLUMN IF NOT EXISTS marital_status varchar(30)`);
      await db.execute(sql`ALTER TABLE contact ADD COLUMN IF NOT EXISTS contract_data jsonb`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS contact_org_draft_idx ON contact (organization_id, is_draft) WHERE is_draft = true`);
      await db.execute(sql`ALTER TABLE lead ADD COLUMN IF NOT EXISTS archived_at timestamp`);
      await db.execute(sql`ALTER TABLE lead ADD COLUMN IF NOT EXISTS is_primary boolean NOT NULL DEFAULT true`);
      await db.execute(sql`ALTER TABLE project_task ADD COLUMN IF NOT EXISTS archived_at timestamp`);
      // The calendar fields are additive too. Keep task reads usable while an
      // older deployment is finishing its migration ledger.
      await db.execute(sql`ALTER TABLE project_task ADD COLUMN IF NOT EXISTS start_at timestamp`);
      await db.execute(sql`ALTER TABLE project_task ADD COLUMN IF NOT EXISTS end_at timestamp`);
      // Tasks nested under a project step; the board reads this column on every
      // task list, so recover it here as well as through the migrator.
      await db.execute(sql`ALTER TABLE project_task ADD COLUMN IF NOT EXISTS step_key varchar(100)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS project_task_project_step_idx ON project_task (project_id, step_key)`);
      await db.execute(sql`ALTER TABLE project_task ALTER COLUMN project_id DROP NOT NULL`);
      // La bandeja selecciona estas columnas al abrir cualquier hilo, incluso
      // cuando todavía no hay adjuntos transcritos.
      await db.execute(sql`ALTER TABLE media_asset ADD COLUMN IF NOT EXISTS transcript text`);
      await db.execute(sql`ALTER TABLE media_asset ADD COLUMN IF NOT EXISTS transcription_status varchar(20) NOT NULL DEFAULT 'not_requested'`);
      await db.execute(sql`CREATE TABLE IF NOT EXISTS contract_document (
        id varchar(255) PRIMARY KEY NOT NULL,
        organization_id varchar(255) NOT NULL REFERENCES organization(id) ON DELETE cascade,
        contact_id varchar(255) REFERENCES contact(id) ON DELETE set null,
        title varchar(255) NOT NULL,
        template varchar(80) NOT NULL DEFAULT 'corretaje',
        campos jsonb NOT NULL,
        created_at timestamp NOT NULL DEFAULT now(),
        updated_at timestamp NOT NULL DEFAULT now()
      )`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS contract_document_org_created_idx ON contract_document (organization_id, created_at)`);

      // Recover the sticky customer flag exactly as the roster migration does,
      // so adding a missing column never turns known customers into prospects.
      await db.execute(sql`
        UPDATE contact c
        SET customer_since = COALESCE(
          (SELECT min(e.occurred_at) FROM lead_stage_event e
           WHERE e.organization_id=c.organization_id AND e.contact_id=c.id AND e.to_stage_kind='won'),
          (SELECT min(l.created_at) FROM lead l
           JOIN pipeline_stage s ON s.id=l.stage_id AND s.organization_id=l.organization_id
           WHERE l.organization_id=c.organization_id AND l.contact_id=c.id AND s.kind='won')
        )
        WHERE c.customer_since IS NULL AND (
          EXISTS (SELECT 1 FROM lead_stage_event e
                  WHERE e.organization_id=c.organization_id AND e.contact_id=c.id AND e.to_stage_kind='won')
          OR EXISTS (SELECT 1 FROM lead l
                     JOIN pipeline_stage s ON s.id=l.stage_id AND s.organization_id=l.organization_id
                     WHERE l.organization_id=c.organization_id AND l.contact_id=c.id AND s.kind='won')
        )
      `);
      await db.execute(sql`
        UPDATE contact SET customer_status='activo'
        WHERE customer_since IS NOT NULL AND customer_status IS NULL
      `);
    })().catch((error) => {
      ready = null;
      throw error;
    });
  }
  return ready;
}
