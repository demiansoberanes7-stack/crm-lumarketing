import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { schemaIsComplete } from "@/server/schema-state";

/**
 * La ficha unificada de inventario (0093) a veces no está aplicada en el
 * despliegue aunque el frontend ya la usa. Esta puerta idempotente agrega las
 * columnas que el agente y el catálogo consultan, para que un turno de IA no
 * muera con `column "tipo" does not exist`.
 */
let ready: Promise<void> | null = null;

export function ensureCatalogFichaSchema(): Promise<void> {
  if (schemaIsComplete()) return Promise.resolve();
  if (!ready) {
    ready = (async () => {
      const db = getDb() as ReturnType<typeof getDb> & {
        execute?: (query: ReturnType<typeof sql>) => Promise<unknown>;
      };
      if (typeof db.execute !== "function") return;
      await db.execute(sql`
        ALTER TABLE catalog_product
        ADD COLUMN IF NOT EXISTS tipo varchar(32) NOT NULL DEFAULT 'producto'
      `);
      await db.execute(sql`
        ALTER TABLE catalog_product
        ADD COLUMN IF NOT EXISTS estado varchar(32) NOT NULL DEFAULT 'disponible'
      `);
      await db.execute(sql`
        ALTER TABLE catalog_product ADD COLUMN IF NOT EXISTS caracteristicas jsonb
      `);
      await db.execute(sql`
        ALTER TABLE catalog_product
        ADD COLUMN IF NOT EXISTS commission_rate_bps integer NOT NULL DEFAULT 0
      `);
      await db.execute(sql`ALTER TABLE catalog_product ADD COLUMN IF NOT EXISTS supplier_id varchar(255)`);
      await db.execute(sql`
        DO $$ BEGIN
          ALTER TABLE catalog_product
            ADD CONSTRAINT catalog_product_commission_rate_check
            CHECK (commission_rate_bps BETWEEN 0 AND 10000);
        EXCEPTION WHEN duplicate_object THEN NULL;
        END $$
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS catalog_product_org_tipo_idx
        ON catalog_product (organization_id, tipo)
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS catalog_product_org_supplier_idx
        ON catalog_product (organization_id, supplier_id)
      `);
    })().catch((error) => {
      ready = null;
      throw error;
    });
  }
  return ready;
}
