/**
 * Finance Service — balance general, KPIs, ingresos y egresos.
 *
 * Calcula totales de pagos (ingresos), gastos, saldos por cliente y cotización.
 * Moneda única de branding.currency (MXN por defecto).
 */
import { eq, and, gte, lte, sql, desc } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { zonedMonthBounds } from "@/lib/dates";
import { scoped } from "@/lib/db/tenant";
import { businessToday } from "@/server/business-settings";
import { publishWebhook } from "@/server/webhooks/dispatcher";
import { createHash } from "node:crypto";
import { nextPaymentDate, previousPaymentDate } from "@/server/finances/debts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type TransactionDb = any;

export type BalancePeriod = {
  from: Date;
  to: Date;
};

/** Rango del mes en curso, cortado en la zona del negocio y con los mismos
 *  extremos que `reportPeriod`: dos «meses actuales» distintos sumaban cifras
 *  diferentes en el KPI y en el reporte de Balance. */
export function currentMonthRange(): BalancePeriod {
  const bounds = zonedMonthBounds();
  return {
    from: new Date(`${bounds.from}T00:00:00Z`),
    to: new Date(`${bounds.to}T23:59:59.999Z`),
  };
}

/** KPIs del mes actual: ingresos, egresos, balance */
export async function getMonthlyBalance(organizationId: string) {
  const db = getDb();
  const { from, to } = currentMonthRange();

  const [ingresos] = await db
    .select({ total: sql<number>`COALESCE(SUM(${schema.payment.monto}), 0)` })
    .from(schema.payment)
    .where(
      and(
        scoped(schema.payment.organizationId, organizationId),
        gte(schema.payment.fecha, from),
        lte(schema.payment.fecha, to)
      )
    );

  const [egresos] = await db
    .select({ total: sql<number>`COALESCE(SUM(${schema.expense.monto}), 0)` })
    .from(schema.expense)
    .where(
      and(
        scoped(schema.expense.organizationId, organizationId),
        gte(schema.expense.fecha, from),
        lte(schema.expense.fecha, to)
      )
    );

  return {
    ingresos: Number(ingresos?.total ?? 0),
    egresos: Number(egresos?.total ?? 0),
    balance: Number(ingresos?.total ?? 0) - Number(egresos?.total ?? 0),
    periodo: { from, to },
  };
}

/** Balance por rango de fechas personalizado */
export async function getBalanceByPeriod(organizationId: string, from: Date, to: Date) {
  const db = getDb();

  const [ingresos] = await db
    .select({ total: sql<number>`COALESCE(SUM(${schema.payment.monto}), 0)` })
    .from(schema.payment)
    .where(
      and(
        scoped(schema.payment.organizationId, organizationId),
        gte(schema.payment.fecha, from),
        lte(schema.payment.fecha, to)
      )
    );

  const [egresos] = await db
    .select({ total: sql<number>`COALESCE(SUM(${schema.expense.monto}), 0)` })
    .from(schema.expense)
    .where(
      and(
        scoped(schema.expense.organizationId, organizationId),
        gte(schema.expense.fecha, from),
        lte(schema.expense.fecha, to)
      )
    );

  return {
    ingresos: Number(ingresos?.total ?? 0),
    egresos: Number(egresos?.total ?? 0),
    balance: Number(ingresos?.total ?? 0) - Number(egresos?.total ?? 0),
    periodo: { from, to },
  };
}

/** Cuentas por cobrar pendientes */
export async function getAccountsReceivable(organizationId: string) {
  const db = getDb();

  const charges = await db
    .select()
    .from(schema.charge)
    .where(
      and(
        scoped(schema.charge.organizationId, organizationId),
        sql`${schema.charge.status} IN ('pendiente', 'parcial')`
      )
    )
    .orderBy(schema.charge.dueDate);

  return charges.map((c) => ({
    ...c,
    saldoPendiente: c.totalAmount - c.paidAmount,
  }));
}

/** Pagos recientes */
export async function getRecentPayments(organizationId: string, limit = 20) {
  const db = getDb();
  return db
    .select()
    .from(schema.payment)
    .where(scoped(schema.payment.organizationId, organizationId))
    .orderBy(desc(schema.payment.fecha))
    .limit(limit);
}

/** Gastos recientes */
export async function getRecentExpenses(organizationId: string, limit = 20) {
  const db = getDb();
  return db
    .select()
    .from(schema.expense)
    .where(scoped(schema.expense.organizationId, organizationId))
    .orderBy(desc(schema.expense.fecha))
    .limit(limit);
}

/** Registrar un pago (ingreso) */
export async function createPayment(
  organizationId: string,
  input: {
    chargeId?: string;
    contactId?: string;
    /** Ya validado por la ruta. */
    supplierId?: string;
    monto: number;
    metodo: string;
    referencia?: string;
    comprobanteUrl?: string;
    notas?: string;
    fecha?: Date;
    requestId?: string;
    /** Ya validado por quien llama. */
    projectId?: string;
  },
  createdBy?: string
): Promise<string> {
  const created = await getDb().transaction(async (db) => {
  const id = input.requestId ? `pay_${createHash("sha256").update(`${organizationId}:${input.requestId}`).digest("hex").slice(0, 40)}` : newId("payment");
  if (input.contactId) {
    const [contact] = await db.select({ id: schema.contact.id }).from(schema.contact).where(scoped(schema.contact.organizationId, organizationId, eq(schema.contact.id, input.contactId)));
    if (!contact) throw new Error("Contacto no válido");
  }
  const [inserted] = await db.insert(schema.payment).values({
    id,
    organizationId,
    chargeId: input.chargeId ?? null,
    contactId: input.contactId ?? null,
    supplierId: input.supplierId ?? null,
    projectId: input.projectId ?? null,
    fecha: input.fecha ?? new Date(),
    monto: input.monto,
    metodo: input.metodo,
    referencia: input.referencia ?? null,
    comprobanteUrl: input.comprobanteUrl ?? null,
    notas: input.notas ?? null,
    createdBy: createdBy ?? null,
  }).onConflictDoNothing().returning({ id: schema.payment.id });
  if (!inserted) return { id, inserted: false as const };

  // Actualizar saldo de la cuenta por cobrar
  if (input.chargeId) {
    const [charge] = await db
      .select()
      .from(schema.charge)
      .where(scoped(schema.charge.organizationId, organizationId, eq(schema.charge.id, input.chargeId)))
      .limit(1).for("update");

    if (!charge) throw new Error("Cuenta por cobrar no válida");
    if (charge.status === "cancelado" || input.monto > charge.totalAmount - charge.paidAmount) throw new Error("El pago supera el saldo pendiente o la cuenta está cancelada");
    const newPaid = charge.paidAmount + input.monto;
    const newStatus = newPaid >= charge.totalAmount ? "pagado" : "parcial";
    await db
      .update(schema.charge)
      .set({ paidAmount: newPaid, status: newStatus, updatedAt: new Date() })
      .where(eq(schema.charge.id, input.chargeId));
  }

  return { id, inserted: true as const };
  });

  if (created.inserted) {
    publishWebhook(organizationId, "payment.created", {
      paymentId: created.id,
      monto: input.monto,
      metodo: input.metodo,
      contactId: input.contactId ?? null,
      chargeId: input.chargeId ?? null,
    });
  }

  return created.id;
}

/** El proveedor del catálogo que se llama igual. Con dos iguales no se elige ninguno. */
async function supplierByName(organizationId: string, name: string | undefined): Promise<string | null> {
  if (!name?.trim()) return null;
  const rows = await getDb().select({ id: schema.supplier.id }).from(schema.supplier)
    .where(scoped(schema.supplier.organizationId, organizationId, sql`lower(btrim(${schema.supplier.name})) = ${name.trim().toLowerCase()}`)).limit(2);
  return rows.length === 1 ? rows[0]!.id : null;
}

/** Registrar un gasto */
export async function createExpense(
  organizationId: string,
  input: {
    descripcion: string;
    categoria: string;
    proveedor?: string;
    monto: number;
    metodo: string;
    referencia?: string;
    comprobanteUrl?: string;
    notas?: string;
    fecha?: Date;
    expedienteId?: string;
    projectId?: string;
  },
  createdBy?: string
): Promise<string> {
  const db = getDb();
  const id = newId("expense");
  const supplierId = await supplierByName(organizationId, input.proveedor);

  await db.insert(schema.expense).values({
    id,
    organizationId,
    expedienteId: input.expedienteId ?? null,
    projectId: input.projectId ?? null,
    fecha: input.fecha ?? new Date(),
    descripcion: input.descripcion,
    categoria: input.categoria,
    proveedor: input.proveedor ?? null,
    supplierId,
    monto: input.monto,
    metodo: input.metodo,
    referencia: input.referencia ?? null,
    comprobanteUrl: input.comprobanteUrl ?? null,
    notas: input.notas ?? null,
    createdBy: createdBy ?? null,
  });

  publishWebhook(organizationId, "expense.created", {
    expenseId: id,
    descripcion: input.descripcion,
    categoria: input.categoria,
    monto: input.monto,
    proveedor: input.proveedor ?? null,
  });

  return id;
}

export type FinanceDeleteResult =
  | { ok: true }
  | { ok: false; code: "not_found"; message: string };

/** Delete an income and restore the linked receivable balance in the same transaction. */
export async function deletePayment(organizationId: string, paymentId: string): Promise<FinanceDeleteResult> {
  return getDb().transaction(async (tx) => {
    const [payment] = await tx.select().from(schema.payment).where(scoped(
      schema.payment.organizationId,
      organizationId,
      eq(schema.payment.id, paymentId)
    )).limit(1).for("update");
    if (!payment) return { ok: false, code: "not_found", message: "Pago no encontrado." };

    if (payment.chargeId) {
      const [charge] = await tx.select().from(schema.charge).where(scoped(
        schema.charge.organizationId,
        organizationId,
        eq(schema.charge.id, payment.chargeId)
      )).limit(1).for("update");
      if (charge) {
        await tx.delete(schema.payment).where(scoped(
          schema.payment.organizationId,
          organizationId,
          eq(schema.payment.id, paymentId)
        ));
        const [totals] = await tx.select({
          paid: sql<number>`coalesce(sum(${schema.payment.monto}), 0)`.mapWith(Number),
        }).from(schema.payment).where(scoped(
          schema.payment.organizationId,
          organizationId,
          eq(schema.payment.chargeId, charge.id)
        ));
        const paidAmount = Math.max(0, Math.min(charge.totalAmount, Number(totals?.paid ?? 0)));
        const status = charge.status === "cancelado"
          ? "cancelado"
          : paidAmount >= charge.totalAmount
            ? "pagado"
            : paidAmount > 0
              ? "parcial"
              : "pendiente";
        await tx.update(schema.charge).set({ paidAmount, status, updatedAt: new Date() }).where(scoped(
          schema.charge.organizationId,
          organizationId,
          eq(schema.charge.id, charge.id)
        ));
        return { ok: true };
      }
    }

    await tx.delete(schema.payment).where(scoped(
      schema.payment.organizationId,
      organizationId,
      eq(schema.payment.id, paymentId)
    ));
    return { ok: true };
  });
}

/** Delete an expense; debt-linked expenses also unwind their payment ledger atomically. */
export async function deleteExpense(organizationId: string, expenseId: string): Promise<FinanceDeleteResult> {
  const today = await businessToday(organizationId);
  return getDb().transaction(async (tx) => {
    const [expense] = await tx.select().from(schema.expense).where(scoped(
      schema.expense.organizationId,
      organizationId,
      eq(schema.expense.id, expenseId)
    )).limit(1).for("update");
    if (!expense) return { ok: false, code: "not_found", message: "Gasto no encontrado." };

    const [debtPayment] = await tx.select().from(schema.companyDebtPayment).where(scoped(
      schema.companyDebtPayment.organizationId,
      organizationId,
      eq(schema.companyDebtPayment.expenseId, expenseId)
    )).limit(1).for("update");
    if (debtPayment) {
      const [debt] = await tx.select().from(schema.companyDebt).where(scoped(
        schema.companyDebt.organizationId,
        organizationId,
        eq(schema.companyDebt.id, debtPayment.debtId)
      )).limit(1).for("update");
      if (debt) {
        await tx.delete(schema.companyDebtPayment).where(scoped(
          schema.companyDebtPayment.organizationId,
          organizationId,
          eq(schema.companyDebtPayment.id, debtPayment.id)
        ));
        const [totals] = await tx.select({
          paid: sql<number>`coalesce(sum(${schema.companyDebtPayment.amount}), 0)`.mapWith(Number),
          count: sql<number>`count(*)::int`,
        }).from(schema.companyDebtPayment).where(scoped(
          schema.companyDebtPayment.organizationId,
          organizationId,
          eq(schema.companyDebtPayment.debtId, debt.id)
        ));
        const paidAmount = Math.max(0, Number(totals?.paid ?? 0));
        const remainingAmount = Math.max(0, debt.originalAmount - paidAmount);
        const [latestPayment] = await tx.select().from(schema.companyDebtPayment).where(scoped(
          schema.companyDebtPayment.organizationId,
          organizationId,
          eq(schema.companyDebtPayment.debtId, debt.id)
        )).orderBy(desc(schema.companyDebtPayment.paidAt)).limit(1);
        const removedWasLatest = !latestPayment || debtPayment.paidAt >= latestPayment.paidAt;
        let nextDate = debt.nextPaymentDate;
        if (remainingAmount === 0) {
          nextDate = null;
        } else if (removedWasLatest) {
          if (latestPayment) {
            nextDate = debt.frequency === "once"
              ? null
              : latestPayment.nextPaymentDateBefore
                ? nextPaymentDate(
                  debt.frequency as Parameters<typeof nextPaymentDate>[0],
                  latestPayment.nextPaymentDateBefore,
                  debt.customInterval,
                  debt.customIntervalUnit as "days" | "weeks" | "months" | null,
                  debt.paymentDay
                )
                : debt.nextPaymentDate
                  ? previousPaymentDate(
                      debt.frequency as Parameters<typeof previousPaymentDate>[0],
                      debt.nextPaymentDate,
                      debt.customInterval,
                      debt.customIntervalUnit as "days" | "weeks" | "months" | null,
                      debt.paymentDay
                    )
                  : debt.dueDate ?? debt.startDate ?? debtPayment.paidAt.toISOString().slice(0, 10);
          } else {
            nextDate = debtPayment.nextPaymentDateBefore ?? debt.dueDate ?? debt.startDate ?? debtPayment.paidAt.toISOString().slice(0, 10);
          }
        }
        const overdue = Boolean((debt.dueDate ?? nextDate) && (debt.dueDate ?? nextDate)! < today);
        const status = debt.status === "cancelada"
          ? "cancelada"
          : remainingAmount === 0
            ? "pagada"
            : paidAmount > 0
              ? "pagada_parcial"
              : overdue
                ? "vencida"
                : "pendiente";
        await tx.update(schema.companyDebt).set({
          remainingAmount,
          paymentsMade: Number(totals?.count ?? 0),
          status,
          nextPaymentDate: debt.status === "cancelada" ? debt.nextPaymentDate : nextDate,
          updatedAt: new Date(),
        }).where(scoped(schema.companyDebt.organizationId, organizationId, eq(schema.companyDebt.id, debt.id)));
      }
    }

    await tx.delete(schema.expense).where(scoped(
      schema.expense.organizationId,
      organizationId,
      eq(schema.expense.id, expenseId)
    ));
    return { ok: true };
  });
}

/** Crear cuenta por cobrar desde cotización aceptada (idempotente) */
export async function createChargeFromQuote(
  organizationId: string,
  quoteId: string
): Promise<string> {
  return getDb().transaction(async (db) =>
    (await createChargeFromQuoteTx(db, organizationId, quoteId)).id
  );
}

/**
 * Núcleo transaccional para enlazar una cotización aceptada con cobranza.
 * `changeQuoteStatus` lo usa dentro de la transacción que acepta la cotización,
 * crea el proyecto/orden y descuenta inventario.
 */
export async function createChargeFromQuoteTx(
  db: TransactionDb,
  organizationId: string,
  quoteId: string
): Promise<{ id: string; created: boolean }> {
  const [existing] = await db
    .select({ id: schema.charge.id })
    .from(schema.charge)
    .where(scoped(schema.charge.organizationId, organizationId, eq(schema.charge.quoteId, quoteId)))
    .limit(1);
  if (existing) return { id: existing.id, created: false };

  const [quote] = await db
    .select()
    .from(schema.quote)
    .where(scoped(schema.quote.organizationId, organizationId, eq(schema.quote.id, quoteId)))
    .limit(1);

  if (!quote) throw new Error("Cotización no encontrada");

  const id = newId("charge");
  const inserted = await db
    .insert(schema.charge)
    .values({
      id,
      organizationId,
      quoteId,
      contactId: quote.contactId,
      concept: `Cotización ${quote.quoteNumber}`,
      totalAmount: quote.total,
      paidAmount: 0,
      status: "pendiente",
    })
    .onConflictDoNothing({
      target: [schema.charge.organizationId, schema.charge.quoteId],
    })
    .returning({ id: schema.charge.id });

  if (inserted[0]) return { id: inserted[0].id, created: true };

  // Dos aceptaciones concurrentes no duplican la cuenta: el índice único es
  // la última defensa, y el perdedor lee el registro creado por la otra tx.
  const [concurrent] = await db
    .select({ id: schema.charge.id })
    .from(schema.charge)
    .where(scoped(schema.charge.organizationId, organizationId, eq(schema.charge.quoteId, quoteId)))
    .limit(1);
  if (concurrent) return { id: concurrent.id, created: false };
  throw new Error("No se pudo crear la cuenta por cobrar de la cotización");
}
