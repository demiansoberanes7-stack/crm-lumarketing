import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { schemaIsComplete } from "@/server/schema-state";

/**
 * El pipeline de clientes se agregó con la migración 0097. En despliegues donde
 * el contenedor arrancó con una imagen anterior o donde el proceso de migración
 * no corrió, la columna puede faltar aunque el frontend ya sea el nuevo.
 * Esta puerta la crea de forma idempotente antes de consultarla y evita que el
 * tablero muera con un 500.
 */
let ready: Promise<void> | null = null;

export function ensurePipelineSchema(): Promise<void> {
  if (schemaIsComplete()) return Promise.resolve();
  if (!ready) {
    ready = (async () => {
      const db = getDb() as ReturnType<typeof getDb> & {
        execute?: (query: ReturnType<typeof sql>) => Promise<unknown>;
      };
      if (typeof db.execute !== "function") return;
      await db.execute(sql`
        ALTER TABLE pipeline_stage
        ADD COLUMN IF NOT EXISTS pipeline varchar(20) NOT NULL DEFAULT 'prospectos'
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS stage_org_pipeline_pos_idx
        ON pipeline_stage (organization_id, pipeline, position)
      `);
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS pipeline (
          id varchar(255) PRIMARY KEY NOT NULL,
          organization_id varchar(255) NOT NULL,
          key varchar(20) NOT NULL,
          name varchar(120) NOT NULL,
          owner_user_id varchar(255),
          is_system boolean NOT NULL DEFAULT false,
          created_by varchar(255),
          created_at timestamp NOT NULL DEFAULT now(),
          archived_at timestamp
        )
      `);
      await db.execute(sql`
        DO $$ BEGIN
          ALTER TABLE pipeline ADD CONSTRAINT pipeline_organization_id_organization_id_fk
            FOREIGN KEY (organization_id) REFERENCES organization(id) ON DELETE CASCADE ON UPDATE NO ACTION;
        EXCEPTION WHEN duplicate_object THEN NULL;
        END $$;
      `);
      await db.execute(sql`
        DO $$ BEGIN
          ALTER TABLE pipeline ADD CONSTRAINT pipeline_owner_user_id_user_id_fk
            FOREIGN KEY (owner_user_id) REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE NO ACTION;
        EXCEPTION WHEN duplicate_object THEN NULL;
        END $$;
      `);
      await db.execute(sql`
        DO $$ BEGIN
          ALTER TABLE pipeline ADD CONSTRAINT pipeline_created_by_user_id_fk
            FOREIGN KEY (created_by) REFERENCES "user"(id) ON DELETE SET NULL ON UPDATE NO ACTION;
        EXCEPTION WHEN duplicate_object THEN NULL;
        END $$;
      `);
      await db.execute(sql`
        CREATE UNIQUE INDEX IF NOT EXISTS pipeline_org_key_uq
        ON pipeline (organization_id, key)
      `);
    })().catch((error) => {
      ready = null;
      throw error;
    });
  }
  return ready;
}
