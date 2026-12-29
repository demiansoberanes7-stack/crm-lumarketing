import { and, desc, eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { DEBT_FREQUENCIES, nextPaymentDate, type DebtFrequency } from "@/lib/debt-dates";
import { businessToday } from "@/server/business-settings";
import { publishWebhook } from "@/server/webhooks/dispatcher";

export { DEBT_FREQUENCIES, nextPaymentDate, type DebtFrequency };

export const DEBT_STATUSES = ["pendiente", "pagada_parcial", "pagada", "vencida", "cancelada"] as const;

export type DebtStatus = (typeof DEBT_STATUSES)[number];

export type CreateDebtInput = {
  organizationId: string;
  actorUserId: string;
  concept: string;
  creditor: string;
  originalAmount: number;
  currency?: string;
  paymentAmount: number;
  startDate?: string | null;
  nextPaymentDate?: string | null;
  dueDate?: string | null;
  frequency?: DebtFrequency;
  customInterval?: number | null;
  customIntervalUnit?: "days" | "weeks" | "months" | null;
  totalPayments?: number | null;
  indefinite?: boolean;
  paymentDay?: number | null;
  responsibleUserId?: string | null;
  notes?: string | null;
};

const DAY_MS = 86_400_000;

/** Reverse one scheduled interval when undoing a legacy payment without a stored snapshot. */
export function previousPaymentDate(
  frequency: DebtFrequency,
  fromIso: string,
  customInterval?: number | null,
  customUnit?: "days" | "weeks" | "months" | null,
  paymentDay?: number | null
): string {
  const from = new Date(`${fromIso}T00:00:00.000Z`);
  if (Number.isNaN(from.getTime())) return fromIso;
  const addDays = (days: number) => new Date(from.getTime() + days * DAY_MS).toISOString().slice(0, 10);
  const addMonths = (months: number) => {
    const targetMonth = from.getUTCMonth() - months;
    const targetYear = from.getUTCFullYear() + Math.floor(targetMonth / 12);
    const normalizedMonth = ((targetMonth % 12) + 12) % 12;
    const lastDay = new Date(Date.UTC(targetYear, normalizedMonth + 1, 0)).getUTCDate();
    const currentLastDay = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 0)).getUTCDate();
    const intendedDay = paymentDay ?? (from.getUTCDate() === currentLastDay ? lastDay : from.getUTCDate());
    return new Date(Date.UTC(targetYear, normalizedMonth, Math.min(intendedDay, lastDay))).toISOString().slice(0, 10);
  };
  switch (frequency) {
    case "once": return fromIso;
    case "weekly": return addDays(-7);
    case "biweekly": return addDays(-14);
    case "monthly": return addMonths(1);
    case "annual": return addMonths(12);
    case "custom": {
      const amount = customInterval ?? 1;
      if (customUnit === "months") return addMonths(amount);
      return addDays(-amount * (customUnit === "weeks" ? 7 : 1));
    }
  }
}

export async function listDebts(organizationId: string, filters: {
  status?: string;
  creditor?: string;
  from?: string;
  to?: string;
  frequency?: string;
} = {}) {
  const conditions = [
    filters.status ? eq(schema.companyDebt.status, filters.status) : undefined,
    filters.creditor ? sql`lower(${schema.companyDebt.creditor}) like ${`%${filters.creditor.toLowerCase()}%`}` : undefined,
    filters.from ? sql`${schema.companyDebt.nextPaymentDate} >= ${filters.from}` : undefined,
    filters.to ? sql`${schema.companyDebt.nextPaymentDate} <= ${filters.to}` : undefined,
    filters.frequency ? eq(schema.companyDebt.frequency, filters.frequency) : undefined,
  ];
  // Las tres lecturas no dependen entre sí: a la vez cuestan un solo viaje a la base.
  const [debts, payments, today] = await Promise.all([getDb().select().from(schema.companyDebt)
    .where(scoped(schema.companyDebt.organizationId, organizationId, ...conditions))
    .orderBy(desc(schema.companyDebt.createdAt))
    .limit(500),
  getDb().select({
    debtId: schema.companyDebtPayment.debtId,
    total: sql<number>`coalesce(sum(${schema.companyDebtPayment.amount}), 0)`.mapWith(Number),
  }).from(schema.companyDebtPayment)
    .where(scoped(schema.companyDebtPayment.organizationId, organizationId))
    .groupBy(schema.companyDebtPayment.debtId),
  // El día del negocio, no el de UTC: por la tarde UTC ya va en mañana y la
  // deuda que vence hoy salía como vencida.
  businessToday(organizationId)]);
  const paidByDebt = new Map(payments.map((row) => [row.debtId, row.total]));
  return debts.map((debt) => ({
    ...debt,
    paidAmount: paidByDebt.get(debt.id) ?? 0,
    isOverdue: debt.status !== "pagada" && debt.status !== "cancelada" && Boolean(debt.dueDate && debt.dueDate < today),
  }));
}

export async function createDebt(input: CreateDebtInput) {
  const id = newId("companyDebt");
  const remaining = input.originalAmount;
  await getDb().insert(schema.companyDebt).values({
    id,
    organizationId: input.organizationId,
    concept: input.concept.trim(),
    creditor: input.creditor.trim(),
    originalAmount: input.originalAmount,
    remainingAmount: remaining,
    currency: input.currency ?? "MXN",
    paymentAmount: input.paymentAmount,
    startDate: input.startDate ?? null,
    nextPaymentDate: input.nextPaymentDate ?? input.startDate ?? null,
    dueDate: input.dueDate ?? null,
    frequency: input.frequency ?? "monthly",
    customInterval: input.customInterval ?? null,
    customIntervalUnit: input.customIntervalUnit ?? null,
    totalPayments: input.totalPayments ?? null,
    indefinite: input.indefinite ?? false,
    paymentDay: input.paymentDay ?? null,
    responsibleUserId: input.responsibleUserId ?? null,
    status: "pendiente",
    notes: input.notes ?? null,
    createdBy: input.actorUserId,
  });
  return id;
}

export async function payDebt(input: {
  organizationId: string;
  actorUserId: string;
  debtId: string;
  amount: number;
  method: string;
  notes?: string | null;
  requestId: string;
}): Promise<{ ok: true; paymentId: string; expenseId: string } | { ok: false; code: string; message: string }> {
  const db = getDb();
  const existing = await db.select({ id: schema.companyDebtPayment.id })
    .from(schema.companyDebtPayment)
    .where(and(
      scoped(schema.companyDebtPayment.organizationId, input.organizationId),
      eq(schema.companyDebtPayment.requestId, input.requestId)
    )).limit(1);
  if (existing[0]) {
    return { ok: false, code: "duplicate_payment", message: "Este pago ya fue registrado." };
  }

  const ledger = await db.transaction(async (tx) => {
    const rows = await tx.select().from(schema.companyDebt)
      .where(scoped(schema.companyDebt.organizationId, input.organizationId, eq(schema.companyDebt.id, input.debtId)))
      .limit(1).for("update");
    const debt = rows[0];
    if (!debt) return { error: { code: "not_found", message: "Deuda no encontrada" } as const };
    if (debt.status === "cancelada" || debt.status === "pagada") {
      return { error: { code: "invalid_status", message: "La deuda no admite nuevos pagos." } as const };
    }
    if (input.amount > debt.remainingAmount) {
      return { error: { code: "amount_too_large", message: "El pago supera el saldo pendiente." } as const };
    }
    const paymentId = newId("companyDebtPayment");
    const expenseId = newId("expense");
    const paidAt = new Date();
    // Con la deuda bloqueada, un reintento simultáneo ya ve el pago del primero.
    const [repeated] = await tx.select({ id: schema.companyDebtPayment.id })
      .from(schema.companyDebtPayment)
      .where(scoped(schema.companyDebtPayment.organizationId, input.organizationId, eq(schema.companyDebtPayment.requestId, input.requestId)))
      .limit(1);
    if (repeated) return { error: { code: "duplicate_payment", message: "Este pago ya fue registrado." } as const };
    // El gasto va primero: el pago lo referencia con una llave foránea. Al revés,
    // la base rechazaba todos los pagos.
    await tx.insert(schema.expense).values({
      id: expenseId,
      organizationId: input.organizationId,
      fecha: paidAt,
      descripcion: `Pago de deuda: ${debt.concept}`,
      categoria: "Deudas",
      proveedor: debt.creditor,
      monto: input.amount,
      currency: debt.currency,
      metodo: input.method,
      referencia: `debt:${debt.id}`,
      notas: input.notes ?? `Abono a deuda ${debt.concept}`,
      createdBy: input.actorUserId,
      createdAt: paidAt,
    });
    await tx.insert(schema.companyDebtPayment).values({
      id: paymentId,
      organizationId: input.organizationId,
      debtId: debt.id,
      amount: input.amount,
      method: input.method,
      notes: input.notes ?? null,
      expenseId,
      nextPaymentDateBefore: debt.nextPaymentDate,
      paidAt,
      requestId: input.requestId,
      recordedBy: input.actorUserId,
    });
    const remaining = debt.remainingAmount - input.amount;
    const paymentsMade = debt.paymentsMade + 1;
    const status: DebtStatus = remaining === 0 ? "pagada" : "pagada_parcial";
    const nextDate = debt.nextPaymentDate && debt.frequency !== "once"
      ? nextPaymentDate(debt.frequency as DebtFrequency, debt.nextPaymentDate, debt.customInterval, (debt.customIntervalUnit as "days" | "weeks" | "months" | null) ?? null, debt.paymentDay)
      : null;
    await tx.update(schema.companyDebt).set({
      remainingAmount: remaining,
      paymentsMade,
      status,
      nextPaymentDate: remaining === 0 ? null : nextDate,
      updatedAt: new Date(),
    }).where(eq(schema.companyDebt.id, debt.id));
    return { debt, paymentId, expenseId, paidAt, remaining };
  });

  if ("error" in ledger && ledger.error) {
    return { ok: false, code: ledger.error.code, message: ledger.error.message };
  }

  publishWebhook(input.organizationId, "expense.created", {
    expenseId: ledger.expenseId,
    descripcion: `Pago de deuda: ${ledger.debt.concept}`,
    categoria: "Deudas",
    monto: input.amount,
    proveedor: ledger.debt.creditor,
  });
  return { ok: true, paymentId: ledger.paymentId, expenseId: ledger.expenseId };
}
