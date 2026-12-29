import { inArray, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { phoneKey } from "@/lib/trace-quality";

/**
 * Alguien del equipo dice si dos fichas son la misma persona. No se borra ni se
 * mezcla nada: cada ficha conserva su origen y las cuentas usan el recorrido de
 * las dos. Se puede cambiar de opinión.
 */
export async function decideMatch(organizationId: string, userId: string, ids: [string, string], decision: "misma_persona" | "distintas"): Promise<boolean> {
  const db = getDb();
  const C = schema.contact;
  const [a, b] = [...ids].sort() as [string, string];
  if (a === b) return false;
  const rows = await db.select({ id: C.id, phone: C.phone, ficha: C.ficha }).from(C).where(scoped(C.organizationId, organizationId, inArray(C.id, [a, b])));
  const [first, second] = rows;
  if (!first || !second) return false;
  const email = (ficha: unknown) => { const value = (ficha as { email?: unknown } | null)?.email; return typeof value === "string" ? value.trim().toLowerCase() : ""; };
  const signals = [
    ...(phoneKey(first.phone) && phoneKey(first.phone) === phoneKey(second.phone) ? ["telefono"] : []),
    ...(email(first.ficha) && email(first.ficha) === email(second.ficha) ? ["correo"] : []),
  ];
  const M = schema.contactMatch;
  const values = { decision, signals, decidedBy: userId, decidedAt: new Date() };
  await db.insert(M).values({ id: newId("contactMatch"), organizationId, contactAId: a, contactBId: b, ...values })
    .onConflictDoUpdate({ target: [M.organizationId, M.contactAId, M.contactBId], set: values, setWhere: sql`${M.organizationId} = ${organizationId}` });
  return true;
}
