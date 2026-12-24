import { and, eq, isNull, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";

/** Conexión o transacción, como en el resto del ciclo comercial. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type DbOrTx = any;

/**
 * Prospectos y Clientes son la misma tabla separada por `customer_since`. Entrar
 * al pipeline Clientes convierte al contacto; sin esto quedaría en el tablero de
 * Clientes y a la vez en el módulo Prospectos.
 */
export async function markAsCustomer(
  db: DbOrTx,
  input: { organizationId: string; contactId: string; at: Date }
): Promise<void> {
  await db
    .update(schema.contact)
    .set({
      customerSince: input.at,
      customerStatus: sql`COALESCE(${schema.contact.customerStatus}, 'activo')`,
      updatedAt: new Date(),
    })
    .where(
      scoped(
        schema.contact.organizationId,
        input.organizationId,
        and(eq(schema.contact.id, input.contactId), isNull(schema.contact.customerSince))
      )
    );
}

let reconciled: Promise<void> | null = null;

/**
 * Contactos que entraron al pipeline Clientes antes de que existiera esa regla.
 * Es un ajuste de datos idempotente, una vez por proceso, y jamás bloquea la
 * lectura de la cartera.
 */
export function reconcilePipelineCustomers(): Promise<void> {
  reconciled ??= (async () => {
    const db = getDb() as ReturnType<typeof getDb> & { execute?: unknown };
    if (typeof db.execute !== "function") return;
    await getDb().execute(sql`
      UPDATE contact c
      SET customer_since = l.since, customer_status = COALESCE(c.customer_status, 'activo')
      FROM (
        SELECT l.organization_id, l.contact_id, min(l.created_at) AS since
        FROM lead l
        JOIN pipeline_stage s ON s.id = l.stage_id AND s.organization_id = l.organization_id
        WHERE s.pipeline = 'clientes' AND l.archived_at IS NULL
        GROUP BY l.organization_id, l.contact_id
      ) l
      WHERE c.id = l.contact_id AND c.organization_id = l.organization_id AND c.customer_since IS NULL
    `);
  })().catch((error) => {
    reconciled = null;
    console.error("[clientes] No se pudo conciliar la cartera con el pipeline:", error);
  });
  return reconciled;
}
