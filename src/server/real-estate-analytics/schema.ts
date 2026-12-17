import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";

let ready: Promise<void> | null = null;

/**
 * Los contenedores anteriores a esta migración no tienen las columnas de
 * captura; el guard es idempotente y no bloquea la lectura del dashboard.
 */
export async function ensureRealEstatePhase1Schema(): Promise<void> {
  if (ready) return ready;
  ready = (async () => {
    const db = getDb() as { execute?: (query: unknown) => Promise<unknown> };
    if (!db.execute) return;
    await db.execute(sql`
      ALTER TABLE "conversation" ADD COLUMN IF NOT EXISTS "first_inbound_at" timestamp;
      ALTER TABLE "conversation" ADD COLUMN IF NOT EXISTS "first_response_at" timestamp;
      ALTER TABLE "booking" ADD COLUMN IF NOT EXISTS "visit_outcome" varchar(20);
    `);
  })().catch((error) => {
    ready = null;
    throw error;
  });
  return ready;
}
