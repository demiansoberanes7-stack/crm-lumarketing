import { desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { calcularBalance, type ExpedienteBalance } from "@/lib/expediente-balance";
import { newId } from "@/lib/db/ids";
import { publishWebhook } from "@/server/webhooks/dispatcher";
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

/**
 * Cerrar la negociación registra la ganancia como ingreso en Contabilidad; los
 * gastos ya están ahí. Reabrirla lo retira, y corregir la ganancia lo corrige.
 */
export async function updateExpedienteBalance(
  organizationId: string,
  id: string,
  input: { gananciaCents?: number | null; status?: "abierto" | "cerrado" },
  userId?: string
): Promise<"ok" | "not_found" | "sin_ganancia"> {
  await ensureExpedientesSchema();
  const { expediente, payment } = schema;
  const result = await getDb().transaction(async (tx) => {
    const own = scoped(expediente.organizationId, organizationId, eq(expediente.id, id));
    const [current] = await tx.select({ title: expediente.title, status: expediente.status, gain: expediente.expectedGainCents }).from(expediente).where(own).limit(1).for("update");
    if (!current) return { code: "not_found" as const };
    const status = input.status ?? current.status;
    const gain = input.gananciaCents === undefined ? current.gain : input.gananciaCents;
    if (status === "cerrado" && !gain) return { code: "sin_ganancia" as const };
    await tx.update(expediente).set({ expectedGainCents: gain, status }).where(own);

    const income = scoped(payment.organizationId, organizationId, eq(payment.expedienteId, id));
    if (status !== "cerrado") {
      await tx.delete(payment).where(income);
      return { code: "ok" as const };
    }
    const corrected = await tx.update(payment).set({ monto: gain! }).where(income).returning({ id: payment.id });
    // Solo al cerrar nace el ingreso: si alguien lo borró después en Contabilidad, no reaparece al editar.
    if (corrected.length > 0 || current.status === "cerrado") return { code: "ok" as const };
    const paymentId = newId("payment");
    await tx.insert(payment).values({
      id: paymentId, organizationId, expedienteId: id, monto: gain!, metodo: "Negociación", referencia: current.title,
      notas: "Ganancia de una negociación cerrada en Expedientes.", createdBy: userId ?? null,
    });
    return { code: "ok" as const, paymentId, monto: gain! };
  });
  if ("paymentId" in result && result.paymentId) publishWebhook(organizationId, "payment.created", { paymentId: result.paymentId, monto: result.monto, metodo: "Negociación", contactId: null, chargeId: null });
  return result.code;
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
