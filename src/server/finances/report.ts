import { and, eq, getTableColumns, gte, lte, desc } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { BUSINESS_TIMEZONE, zonedMonthBounds } from "@/lib/dates";
import { partyName } from "@/server/party";
import { getBranding } from "@/server/branding";
import { totalsByCurrency } from "@/lib/money-totals";
export function reportPeriod(search: URLSearchParams, timezone = BUSINESS_TIMEZONE) {
  const start = search.get("from"); const end = search.get("to");
  if (!!start !== !!end) throw new Error("Indica ambas fechas");
  // El mes en curso se corta en la zona del negocio: en UTC el día 1 del mes
  // siguiente llega 6 horas antes, así que la última tarde del mes el reporte
  // abría en un mes que todavía no existe y salía vacío.
  const bounds = zonedMonthBounds(new Date(), timezone);
  const from = start ?? bounds.from;
  const to = end ?? bounds.to;
  for (const value of [from, to]) {
    const date = new Date(`${value}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw new Error("Fecha no válida");
  }
  if (from > to) throw new Error("La fecha inicial debe ser anterior a la final");
  return { from: new Date(`${from}T00:00:00Z`), to: new Date(`${to}T23:59:59.999Z`) };
}
export async function financialReport(organizationId: string, period: { from: Date; to: Date }) {
  const { currency } = await getBranding(organizationId);
  return getDb().transaction(async (db) => {
    // Las tres en una sola vuelta a la base, sobre la misma foto de los datos.
    // `SET TRANSACTION` va primero en la fila: tiene que correr antes que cualquier lectura.
    const [, payments, expenses, charges] = await Promise.all([db.setTransaction({ isolationLevel: "repeatable read", accessMode: "read only" }), db.select({ ...getTableColumns(schema.payment), contactName: partyName(), projectName: schema.project.name }).from(schema.payment)
      .leftJoin(schema.contact, and(eq(schema.contact.id, schema.payment.contactId), eq(schema.contact.organizationId, organizationId)))
      .leftJoin(schema.supplier, and(eq(schema.supplier.id, schema.payment.supplierId), eq(schema.supplier.organizationId, organizationId)))
      .leftJoin(schema.project, and(eq(schema.project.id, schema.payment.projectId), eq(schema.project.organizationId, organizationId)))
      .where(scoped(schema.payment.organizationId, organizationId, gte(schema.payment.fecha, period.from), lte(schema.payment.fecha, period.to))).orderBy(desc(schema.payment.fecha)),
    db.select({ ...getTableColumns(schema.expense), expedienteTitle: schema.expediente.title, projectName: schema.project.name }).from(schema.expense)
      .leftJoin(schema.expediente, and(eq(schema.expediente.id, schema.expense.expedienteId), eq(schema.expediente.organizationId, organizationId)))
      .leftJoin(schema.project, and(eq(schema.project.id, schema.expense.projectId), eq(schema.project.organizationId, organizationId)))
      .where(scoped(schema.expense.organizationId, organizationId, gte(schema.expense.fecha, period.from), lte(schema.expense.fecha, period.to))).orderBy(desc(schema.expense.fecha)),
    db.select({ ...getTableColumns(schema.charge), contactName: partyName() }).from(schema.charge)
      .leftJoin(schema.contact, and(eq(schema.contact.id, schema.charge.contactId), eq(schema.contact.organizationId, organizationId)))
      .leftJoin(schema.supplier, and(eq(schema.supplier.id, schema.charge.supplierId), eq(schema.supplier.organizationId, organizationId)))
      .where(scoped(schema.charge.organizationId, organizationId))]);
    // El abono a una cuenta no repite quién paga: lo dice la cuenta.
    const chargeParty = new Map(charges.map((c) => [c.id, c.contactName]));
    const porMoneda = totalsByCurrency(currency, payments, expenses);
    return { balance: { ...porMoneda[0]!, porMoneda, periodo: period }, pagosRecientes: payments.map((p) => ({ ...p, contactName: p.contactName ?? chargeParty.get(p.chargeId ?? "") ?? null })), gastosRecientes: expenses, cuentasPorCobrar: charges.filter((c) => c.status !== "cancelado" && c.totalAmount > c.paidAmount) };
  });
}
