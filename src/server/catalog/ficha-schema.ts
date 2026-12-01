import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";

/**
 * La ficha unificada de inventario (0093) a veces no está aplicada en el
 * despliegue aunque el frontend ya la usa. Esta puerta idempotente agrega las
 * columnas que el agente y el catálogo consultan, para que un turno de IA no
 * muera con `column "tipo" does not exist`.
 */
let ready: Promise<void> | null = null;

export function ensureCatalogFichaSchema(): Promise<void> {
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
        CREATE INDEX IF NOT EXISTS catalog_product_org_tipo_idx
        ON catalog_product (organization_id, tipo)
      `);
    })().catch((error) => {
      ready = null;
      throw error;
    });
  }
  return ready;
}
