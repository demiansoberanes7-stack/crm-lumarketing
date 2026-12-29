import { registerSale } from "@/server/leads/sale";
import { and, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { calcularBalance, type ExpedienteBalance } from "@/lib/expediente-balance";
import { newId } from "@/lib/db/ids";
import { publishWebhook } from "@/server/webhooks/dispatcher";
import { partyName } from "@/server/party";
import { ensureExpedientesSchema } from "./schema";

export async function expedienteExists(organizationId: string, id: string): Promise<boolean> {
  await ensureExpedientesSchema();
  const [row] = await getDb().select({ id: schema.expediente.id }).from(schema.expediente)
    .where(scoped(schema.expediente.organizationId, organizationId, eq(schema.expediente.id, id))).limit(1);
  return Boolean(row);
}

/** Distinguen el ingreso que nace al cerrar de un pago que alguien capturó y solo se ligó. */
const METODO_CIERRE = "Negociación";
const NOTAS_CIERRE = "Ganancia de una negociación cerrada en Expedientes.";
const nacioAlCerrar = () => and(eq(schema.payment.metodo, METODO_CIERRE), eq(schema.payment.notas, NOTAS_CIERRE));

const gastoColumns = {
  id: schema.expense.id,
  descripcion: schema.expense.descripcion,
  categoria: schema.expense.categoria,
  proveedor: schema.expense.proveedor,
  monto: schema.expense.monto,
  currency: schema.expense.currency,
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
  const [ingreso] = await db.select({ monto: schema.payment.monto, capturado: sql<boolean>`not coalesce(${nacioAlCerrar()}, false)` }).from(schema.payment)
    .where(scoped(schema.payment.organizationId, organizationId, eq(schema.payment.expedienteId, id))).limit(1);
  return { status: dossier.status, ...calcularBalance(dossier.gananciaCents, gastosCents), gastos, ingreso: ingreso ?? null };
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
 * Con `paymentId` el ingreso es un pago que ya estaba capturado: se liga en vez
 * de sumarse otra vez, y nunca se borra ni cambia de monto desde aquí.
 */
export async function updateExpedienteBalance(
  organizationId: string,
  id: string,
  input: { gananciaCents?: number | null; status?: "abierto" | "cerrado"; paymentId?: string },
  userId?: string
): Promise<"ok" | "not_found" | "sin_ganancia" | "pago_no_disponible"> {
  await ensureExpedientesSchema();
  const { expediente, payment } = schema;
  const result = await getDb().transaction(async (tx) => {
    const own = scoped(expediente.organizationId, organizationId, eq(expediente.id, id));
    const [current] = await tx.select({ title: expediente.title, status: expediente.status, gain: expediente.expectedGainCents, contactId: expediente.contactId }).from(expediente).where(own).limit(1).for("update");
    if (!current) return { code: "not_found" as const };
    const status = input.status ?? current.status;
    const income = scoped(payment.organizationId, organizationId, eq(payment.expedienteId, id));
    let gain = input.gananciaCents === undefined ? current.gain : input.gananciaCents;
    const closing = status === "cerrado" && current.status !== "cerrado";
    let linked = false;
    if (closing && input.paymentId) {
      const [existing] = await tx.update(payment).set({ expedienteId: id })
        .where(scoped(payment.organizationId, organizationId, and(eq(payment.id, input.paymentId), isNull(payment.expedienteId), isNull(payment.supplierId))))
        .returning({ monto: payment.monto });
      if (!existing) return { code: "pago_no_disponible" as const };
      gain ||= existing.monto;
      linked = true;
    }
    if (status === "cerrado" && !gain) return { code: "sin_ganancia" as const };
    const closedAt = closing ? new Date() : null;
    await tx.update(expediente).set({ expectedGainCents: gain, status, ...(closing ? { closedAt } : status !== "cerrado" ? { closedAt: null } : {}) }).where(own);
    const sale = closing ? { contactId: current.contactId, at: closedAt! } : null;

    if (status !== "cerrado") {
      await tx.delete(payment).where(and(income, nacioAlCerrar()));
      await tx.update(payment).set({ expedienteId: null }).where(income);
      return { code: "ok" as const };
    }
    if (linked) return { code: "ok" as const, sale };
    const corrected = await tx.update(payment).set({ monto: gain! }).where(and(income, nacioAlCerrar())).returning({ id: payment.id });
    // Solo al cerrar nace el ingreso: si alguien lo borró después en Contabilidad, no reaparece al editar.
    if (corrected.length > 0 || !closing) return { code: "ok" as const, sale };
    const paymentId = newId("payment");
    await tx.insert(payment).values({
      id: paymentId, organizationId, expedienteId: id, contactId: current.contactId, monto: gain!, metodo: METODO_CIERRE, referencia: current.title,
      notas: NOTAS_CIERRE, createdBy: userId ?? null,
    });
    return { code: "ok" as const, paymentId, monto: gain!, sale, contactId: current.contactId };
  });
  if ("paymentId" in result && result.paymentId) publishWebhook(organizationId, "payment.created", { paymentId: result.paymentId, monto: result.monto, metodo: METODO_CIERRE, contactId: result.contactId ?? null, chargeId: null });
  // Negociación cerrada con cliente: es una venta, igual que una cotización aceptada.
  if ("sale" in result && result.sale?.contactId) await registerSale({ organizationId, contactId: result.sale.contactId, actorUserId: userId ?? null, occurredAt: result.sale.at });
  return result.code;
}

/** Cambia de qué cliente es la negociación. Si ya estaba cerrada, su ingreso y su venta se unen a esa persona. */
export async function setExpedienteContact(organizationId: string, id: string, contactId: string | null, userId?: string): Promise<void> {
  const { expediente, payment } = schema;
  const [row] = await getDb().update(expediente).set({ contactId }).where(scoped(expediente.organizationId, organizationId, eq(expediente.id, id))).returning({ status: expediente.status, closedAt: expediente.closedAt });
  if (row?.status !== "cerrado") return;
  await getDb().update(payment).set({ contactId }).where(scoped(payment.organizationId, organizationId, and(eq(payment.expedienteId, id), nacioAlCerrar())));
  if (contactId) await registerSale({ organizationId, contactId, actorUserId: userId ?? null, occurredAt: row.closedAt ?? undefined });
}

/** Pagos ya capturados que podrían ser el ingreso de una negociación por cerrar. */
export async function listUnlinkedPayments(organizationId: string) {
  const { payment, contact, supplier } = schema;
  return getDb().select({ id: payment.id, monto: payment.monto, fecha: payment.fecha, metodo: payment.metodo, referencia: payment.referencia, contactName: partyName() }).from(payment)
    .leftJoin(contact, and(eq(contact.id, payment.contactId), eq(contact.organizationId, organizationId)))
    .leftJoin(supplier, and(eq(supplier.id, payment.supplierId), eq(supplier.organizationId, organizationId)))
    .where(scoped(payment.organizationId, organizationId, and(isNull(payment.expedienteId), isNull(payment.supplierId))))
    .orderBy(desc(payment.fecha)).limit(200);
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
