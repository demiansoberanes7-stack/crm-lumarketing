import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";

/**
 * El pipeline de clientes se agregó con la migración 0097. En despliegues donde
 * el contenedor arrancó con una imagen anterior o donde el proceso de migración
 * no corrió, la columna puede faltar aunque el frontend ya sea el nuevo.
 * Esta puerta la crea de forma idempotente antes de consultarla y evita que el
 * tablero muera con un 500.
 */
let ready: Promise<void> | null = null;

export function ensurePipelineSchema(): Promise<void> {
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
    })().catch((error) => {
      ready = null;
      throw error;
    });
  }
  return ready;
}
