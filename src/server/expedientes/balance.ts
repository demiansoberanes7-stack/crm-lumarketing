import { desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { calcularBalance, type ExpedienteBalance } from "@/lib/expediente-balance";
import { ensureExpedientesSchema } from "./schema";

export async function expedienteExists(organizationId: string, id: string): Promise<boolean> {
  await ensureExpedientesSchema();
  const [row] = await getDb().select({ id: schema.expediente.id }).from(schema.expediente)
    .where(scoped(schema.expediente.organizationId, organizationId, eq(schema.expediente.id, id))).limit(1);
  return Boolean(row);
}

const gastoColumns = {
  id: schema.expense.id,
  descripcion: schema.expense.descripcion,
  categoria: schema.expense.categoria,
  proveedor: schema.expense.proveedor,
  monto: schema.expense.monto,
  fecha: schema.expense.fecha,
};

/** Los gastos son filas de Contabilidad ligadas al expediente, nunca una copia. */
export async function getExpedienteBalance(organizationId: string, id: string) {
  await ensureExpedientesSchema();
  const db = getDb();
  const [dossier] = await db.select({ status: schema.expediente.status, gananciaCents: schema.expediente.expectedGainCents })
    .from(schema.expediente)
    .where(scoped(schema.expediente.organizationId, organizationId, eq(schema.expediente.id, id))).limit(1);
  if (!dossier) return null;
  const gastos = await db.select(gastoColumns).from(schema.expense)
    .where(scoped(schema.expense.organizationId, organizationId, eq(schema.expense.expedienteId, id)))
    .orderBy(desc(schema.expense.fecha));
  const gastosCents = gastos.reduce((total, gasto) => total + gasto.monto, 0);
  return { status: dossier.status, ...calcularBalance(dossier.gananciaCents, gastosCents), gastos };
}

/** Balance de cada expediente para el listado, en una sola consulta de gastos. */
export async function balancesByExpediente(
  organizationId: string,
  dossiers: { id: string; expectedGainCents: number | null }[]
): Promise<Map<string, ExpedienteBalance>> {
  const totals = await getDb().select({
    id: schema.expense.expedienteId,
    total: sql<string>`coalesce(sum(${schema.expense.monto}), 0)`,
  }).from(schema.expense)
    .where(scoped(schema.expense.organizationId, organizationId, isNotNull(schema.expense.expedienteId)))
    .groupBy(schema.expense.expedienteId);
  const spent = new Map(totals.map((row) => [row.id, Number(row.total)]));
  return new Map(dossiers.map((row) => [row.id, calcularBalance(row.expectedGainCents, spent.get(row.id) ?? 0)]));
}

export async function updateExpedienteBalance(
  organizationId: string,
  id: string,
  input: { gananciaCents?: number | null; status?: "abierto" | "cerrado" }
): Promise<boolean> {
  await ensureExpedientesSchema();
  const updated = await getDb().update(schema.expediente)
    .set({ expectedGainCents: input.gananciaCents, status: input.status })
    .where(scoped(schema.expediente.organizationId, organizationId, eq(schema.expediente.id, id)))
    .returning({ id: schema.expediente.id });
  return updated.length > 0;
}

/** Gastos de Contabilidad que todavía no pertenecen a ningún expediente. */
export async function listUnlinkedExpenses(organizationId: string) {
  return getDb().select(gastoColumns).from(schema.expense)
    .where(scoped(schema.expense.organizationId, organizationId, isNull(schema.expense.expedienteId)))
    .orderBy(desc(schema.expense.fecha)).limit(200);
}

/** Solo liga gastos libres: uno ya contado en otro expediente no se mueve en silencio. */
export async function linkExpense(organizationId: string, id: string, expenseId: string): Promise<boolean> {
  const updated = await getDb().update(schema.expense).set({ expedienteId: id })
    .where(scoped(schema.expense.organizationId, organizationId, eq(schema.expense.id, expenseId), isNull(schema.expense.expedienteId)))
    .returning({ id: schema.expense.id });
  return updated.length > 0;
}

export async function unlinkExpense(organizationId: string, id: string, expenseId: string): Promise<boolean> {
  const updated = await getDb().update(schema.expense).set({ expedienteId: null })
    .where(scoped(schema.expense.organizationId, organizationId, eq(schema.expense.id, expenseId), eq(schema.expense.expedienteId, id)))
    .returning({ id: schema.expense.id });
  return updated.length > 0;
}
