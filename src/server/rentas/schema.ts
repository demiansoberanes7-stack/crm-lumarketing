import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { schemaIsComplete } from "@/server/schema-state";

let ready: Promise<void> | null = null;

/** Garantiza el esquema de créditos/rentas si una imagen previa no ejecutó 0094. */
export function ensureRentasSchema(): Promise<void> {
  if (schemaIsComplete()) return Promise.resolve();
  if (!ready) {
    ready = (async () => {
      const db = getDb() as ReturnType<typeof getDb> & {
        execute?: (query: ReturnType<typeof sql>) => Promise<unknown>;
      };
      if (typeof db.execute !== "function") return;
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS rental_contract (
          id varchar(255) PRIMARY KEY NOT NULL,
          organization_id varchar(255) NOT NULL,
          inventory_id varchar(255),
          contact_id varchar(255),
          tenant_name varchar(255) NOT NULL,
          monthly_rent bigint NOT NULL,
          deposit bigint NOT NULL DEFAULT 0,
          currency varchar(10) NOT NULL DEFAULT 'MXN',
          start_date date NOT NULL,
          end_date date NOT NULL,
          payment_day integer NOT NULL DEFAULT 1,
          status varchar(20) NOT NULL DEFAULT 'vigente',
          notes text,
          assigned_user_id varchar(255),
          created_by varchar(255),
          created_at timestamp NOT NULL DEFAULT now(),
          updated_at timestamp NOT NULL DEFAULT now()
        )
      `);
      await db.execute(sql`ALTER TABLE rental_contract ADD COLUMN IF NOT EXISTS assigned_user_id varchar(255)`);
      await db.execute(sql`ALTER TABLE charge ADD COLUMN IF NOT EXISTS rental_contract_id varchar(255)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS rental_contract_org_idx ON rental_contract (organization_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS rental_contract_org_status_idx ON rental_contract (organization_id, status)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS rental_contract_org_assigned_user_idx ON rental_contract (organization_id, assigned_user_id)`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS charge_rental_contract_idx ON charge (rental_contract_id)`);
    })().catch((error) => {
      ready = null;
      throw error;
    });
  }
  return ready;
}
