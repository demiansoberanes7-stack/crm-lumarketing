import { and, asc, count, desc, eq, isNull, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { addDays, coverage, subscriptionState, type Business, type Payment, type PaymentInput, type Plan, type PlanInput, type SubscriptionInput } from "@/lib/saas";
import { primaryInstance } from "@/server/auth/on-signup";
import { getBusinessSettings } from "@/server/business-settings";
import { countUsage, forgetSuspensions } from "./access";

/**
 * Panel SaaS. Cruza negocios a propósito, así que solo lo llaman las rutas de
 * quien opera la instancia (`withOperator`). La única lectura para un cliente es
 * `ownPlan`, que recibe su propio negocio.
 */
const { organization, member, contact, catalogProduct, saasPlan, saasSubscription, saasPayment } = schema;

export class SaasError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

/** El día de hoy donde opera la instancia, no en el servidor. */
export async function today(): Promise<string> {
  const primary = await primaryInstance();
  const timeZone = primary ? (await getBusinessSettings(primary.organizationId)).timezone : "America/Tijuana";
  return new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date());
}

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];
async function audit(tx: Tx, actorUserId: string, action: string, target: { id: string; name: string } | null, metadata: Record<string, unknown>) {
  const [actor] = await tx.select({ email: schema.user.email }).from(schema.user).where(eq(schema.user.id, actorUserId)).limit(1);
  await tx.insert(schema.instanceAdminAudit).values({
    id: newId("instanceAdminAudit"), actorUserId, actorEmail: actor?.email ?? "", action,
    targetOrganizationId: target?.id ?? null, targetOrganizationName: target?.name ?? null, metadata,
  });
}

const toPlan = (row: typeof saasPlan.$inferSelect, businesses: number): Plan => ({
  id: row.id, name: row.name, description: row.description, priceCents: row.priceCents, currency: row.currency as Plan["currency"], period: row.period,
  trialDays: row.trialDays, active: row.active, businesses,
  limits: { usuarios: row.maxUsers, contactos: row.maxContacts, propiedades: row.maxProperties },
});
const planColumns = (input: PlanInput) => ({
  name: input.name, description: input.description || null, priceCents: input.priceCents, currency: input.currency, period: input.period,
  trialDays: input.trialDays, active: input.active, maxUsers: input.limits.usuarios, maxContacts: input.limits.contactos, maxProperties: input.limits.propiedades,
});

export async function listPlans(): Promise<Plan[]> {
  const rows = await getDb().select({ plan: saasPlan, businesses: count(saasSubscription.organizationId) }).from(saasPlan)
    .leftJoin(saasSubscription, eq(saasSubscription.planId, saasPlan.id)).groupBy(saasPlan.id)
    .orderBy(desc(saasPlan.active), asc(saasPlan.priceCents), asc(saasPlan.name));
  return rows.map(({ plan, businesses }) => toPlan(plan, businesses));
}

export async function createPlan(actorUserId: string, input: PlanInput): Promise<string> {
  const id = newId("saasPlan");
  await getDb().transaction(async (tx) => {
    await tx.insert(saasPlan).values({ id, ...planColumns(input) });
    await audit(tx, actorUserId, "saas.plan.create", null, { planId: id, name: input.name });
  });
  return id;
}

export async function updatePlan(actorUserId: string, id: string, input: PlanInput): Promise<void> {
  await getDb().transaction(async (tx) => {
    const [row] = await tx.update(saasPlan).set({ ...planColumns(input), updatedAt: new Date() }).where(eq(saasPlan.id, id)).returning({ id: saasPlan.id });
    if (!row) throw new SaasError(404, "not_found", "Ese plan ya no existe.");
    await audit(tx, actorUserId, "saas.plan.update", null, { planId: id, name: input.name });
  });
}

export async function deletePlan(actorUserId: string, id: string): Promise<void> {
  await getDb().transaction(async (tx) => {
    const [plan] = await tx.select({ name: saasPlan.name }).from(saasPlan).where(eq(saasPlan.id, id)).limit(1).for("update");
    if (!plan) throw new SaasError(404, "not_found", "Ese plan ya no existe.");
    const [used] = await tx.select({ n: count() }).from(saasSubscription).where(eq(saasSubscription.planId, id));
    if (used?.n) throw new SaasError(409, "in_use", "Hay negocios con este plan. Cámbialos de plan primero o deja el plan inactivo.");
    await tx.delete(saasPlan).where(eq(saasPlan.id, id));
    await audit(tx, actorUserId, "saas.plan.delete", null, { planId: id, name: plan.name });
  });
}

export async function listBusinesses(): Promise<Business[]> {
  const db = getDb();
  const [rows, primary, date, users, contacts, properties] = await Promise.all([
    db.select({ id: organization.id, name: organization.name, createdAt: organization.createdAt, subscription: saasSubscription, plan: saasPlan }).from(organization)
      .leftJoin(saasSubscription, eq(saasSubscription.organizationId, organization.id)).leftJoin(saasPlan, eq(saasPlan.id, saasSubscription.planId))
      .orderBy(asc(organization.createdAt), asc(organization.id)),
    primaryInstance(),
    today(),
    db.select({ id: member.organizationId, n: count() }).from(member).groupBy(member.organizationId),
    db.select({ id: contact.organizationId, n: count() }).from(contact).where(and(isNull(contact.archivedAt), eq(contact.isDraft, false))).groupBy(contact.organizationId),
    db.select({ id: catalogProduct.organizationId, n: count() }).from(catalogProduct).groupBy(catalogProduct.organizationId),
  ]);
  const of = (list: { id: string; n: number }[], id: string) => list.find((item) => item.id === id)?.n ?? 0;
  return rows.map(({ id, name, createdAt, subscription, plan }) => ({
    id, name, createdAt: createdAt.toISOString(), isPrincipal: id === primary?.organizationId,
    usage: { usuarios: of(users, id), contactos: of(contacts, id), propiedades: of(properties, id) },
    limits: plan && { usuarios: plan.maxUsers, contactos: plan.maxContacts, propiedades: plan.maxProperties },
    subscription: subscription && plan && {
      planId: plan.id, planName: plan.name, status: subscription.status, priceCents: subscription.priceCents, currency: subscription.currency,
      period: subscription.period, trialEndsOn: subscription.trialEndsOn, paidUntil: subscription.paidUntil, notes: subscription.notes,
    },
    ...subscriptionState(subscription, date),
  }));
}

/** Bloquea la suscripción del negocio mientras se cambia: dos toques seguidos no se pisan. */
async function lockTarget(tx: Tx, organizationId: string) {
  const [target] = await tx.select({ id: organization.id, name: organization.name }).from(organization).where(eq(organization.id, organizationId)).limit(1).for("update");
  if (!target) throw new SaasError(404, "not_found", "Ese negocio ya no existe.");
  if ((await primaryInstance())?.organizationId === organizationId) throw new SaasError(400, "principal", "Tu negocio principal no lleva plan ni se puede suspender.");
  const [subscription] = await tx.select().from(saasSubscription).where(eq(saasSubscription.organizationId, organizationId)).limit(1);
  return { target, subscription: subscription ?? null };
}

/** Pone o cambia el plan. La primera vez arranca la prueba, si el plan la tiene. */
export async function setSubscription(actorUserId: string, organizationId: string, input: SubscriptionInput): Promise<void> {
  const date = await today();
  await getDb().transaction(async (tx) => {
    const { target, subscription } = await lockTarget(tx, organizationId);
    const [plan] = await tx.select().from(saasPlan).where(eq(saasPlan.id, input.planId)).limit(1);
    if (!plan || (!plan.active && subscription?.planId !== plan.id)) throw new SaasError(422, "invalid_plan", "Elige un plan activo.");
    const changed = {
      planId: plan.id, priceCents: input.priceCents ?? plan.priceCents, currency: plan.currency, period: plan.period, updatedAt: new Date(),
      ...(input.notes !== undefined ? { notes: input.notes || null } : {}),
      ...(input.trialEndsOn !== undefined ? { trialEndsOn: input.trialEndsOn } : {}),
      ...(input.paidUntil !== undefined ? { paidUntil: input.paidUntil } : {}),
    };
    if (subscription) await tx.update(saasSubscription).set(changed).where(eq(saasSubscription.organizationId, organizationId));
    else {
      const trial = plan.trialDays > 0;
      await tx.insert(saasSubscription).values({ organizationId, status: trial ? "prueba" : "activo", ...(trial ? { trialEndsOn: addDays(date, plan.trialDays) } : {}), ...changed });
    }
    await audit(tx, actorUserId, "saas.plan.assign", target, { planId: plan.id, plan: plan.name, priceCents: changed.priceCents, currency: plan.currency });
  });
}

export async function setSuspended(actorUserId: string, organizationId: string, suspended: boolean): Promise<void> {
  await getDb().transaction(async (tx) => {
    const { target, subscription } = await lockTarget(tx, organizationId);
    if (!subscription) throw new SaasError(422, "no_plan", "Primero ponle un plan a este negocio.");
    if ((subscription.status === "suspendido") === suspended) return;
    // Al reactivar vuelve a su prueba si nunca pagó y todavía le quedaba.
    const back = subscription.paidUntil === null && subscription.trialEndsOn !== null ? "prueba" as const : "activo" as const;
    await tx.update(saasSubscription).set({ status: suspended ? "suspendido" : back, suspendedAt: suspended ? new Date() : null, updatedAt: new Date() }).where(eq(saasSubscription.organizationId, organizationId));
    await audit(tx, actorUserId, suspended ? "saas.suspend" : "saas.reactivate", target, {});
  });
  forgetSuspensions();
}

/** Anota un pago ya recibido: aquí no se cobra nada. Deja el negocio activo hasta donde cubre. */
export async function recordPayment(actorUserId: string, organizationId: string, input: PaymentInput): Promise<{ coversUntil: string }> {
  const date = await today();
  if (input.paidOn > date) throw new SaasError(422, "future", "La fecha del pago no puede ser futura.");
  const result = await getDb().transaction(async (tx) => {
    const { target, subscription } = await lockTarget(tx, organizationId);
    const [repeated] = await tx.select({ coversUntil: saasPayment.coversUntil }).from(saasPayment)
      .where(and(eq(saasPayment.requestId, input.requestId), eq(saasPayment.organizationId, organizationId))).limit(1);
    if (repeated) return repeated;
    if (!subscription) throw new SaasError(422, "no_plan", "Primero ponle un plan a este negocio.");
    const [plan] = await tx.select({ name: saasPlan.name }).from(saasPlan).where(eq(saasPlan.id, subscription.planId)).limit(1);
    const coversUntil = coverage(subscription.paidUntil, date, subscription.period, input.periods);
    await tx.insert(saasPayment).values({
      id: newId("saasPayment"), organizationId, organizationName: target.name, planName: plan?.name ?? "", requestId: input.requestId,
      amountCents: input.amountCents, currency: subscription.currency, method: input.method, paidOn: input.paidOn, coversUntil,
      previousStatus: subscription.status, previousPaidUntil: subscription.paidUntil, notes: input.notes || null, recordedBy: actorUserId,
    });
    await tx.update(saasSubscription).set({ status: "activo", paidUntil: coversUntil, suspendedAt: null, updatedAt: new Date() }).where(eq(saasSubscription.organizationId, organizationId));
    await audit(tx, actorUserId, "saas.payment.create", target, { amountCents: input.amountCents, currency: subscription.currency, coversUntil });
    return { coversUntil };
  });
  forgetSuspensions();
  return result;
}

const latest = (organizationId: string) => and(eq(saasPayment.organizationId, organizationId), isNull(saasPayment.voidedAt));

/** Solo el último: anular uno de en medio dejaría mal lo que cubren los que siguieron. */
export async function voidPayment(actorUserId: string, paymentId: string): Promise<void> {
  await getDb().transaction(async (tx) => {
    const [payment] = await tx.select().from(saasPayment).where(eq(saasPayment.id, paymentId)).limit(1);
    if (!payment?.organizationId) throw new SaasError(404, "not_found", "Ese pago ya no se puede anular.");
    const { target, subscription } = await lockTarget(tx, payment.organizationId);
    const [last] = await tx.select({ id: saasPayment.id }).from(saasPayment).where(latest(payment.organizationId)).orderBy(desc(saasPayment.createdAt), desc(saasPayment.id)).limit(1);
    if (last?.id !== paymentId) throw new SaasError(409, "not_last", "Solo se puede anular el último pago de ese negocio.");
    await tx.update(saasPayment).set({ voidedAt: new Date() }).where(eq(saasPayment.id, paymentId));
    // Si después se suspendió a mano, sigue suspendido.
    if (subscription) {
      const status = subscription.status === "suspendido" ? "suspendido" as const : payment.previousStatus;
      await tx.update(saasSubscription).set({ status, paidUntil: payment.previousPaidUntil, suspendedAt: status === "suspendido" ? subscription.suspendedAt ?? new Date() : null, updatedAt: new Date() }).where(eq(saasSubscription.organizationId, payment.organizationId));
    }
    await audit(tx, actorUserId, "saas.payment.void", target, { paymentId, amountCents: payment.amountCents, currency: payment.currency });
  });
  forgetSuspensions();
}

export async function listPayments(organizationId?: string, limit = 200): Promise<Payment[]> {
  const rows = await getDb().select({
    payment: saasPayment,
    isLast: sql<boolean>`${saasPayment.voidedAt} is null and ${saasPayment.organizationId} is not null and not exists (select 1 from saas_payment n where n.organization_id = ${saasPayment.organizationId} and n.voided_at is null and (n.created_at, n.id) > (${saasPayment.createdAt}, ${saasPayment.id}))`,
  }).from(saasPayment).where(organizationId ? eq(saasPayment.organizationId, organizationId) : undefined).orderBy(desc(saasPayment.createdAt), desc(saasPayment.id)).limit(limit);
  return rows.map(({ payment, isLast }) => ({
    id: payment.id, organizationId: payment.organizationId, organizationName: payment.organizationName, planName: payment.planName, amountCents: payment.amountCents, currency: payment.currency,
    method: payment.method as Payment["method"], paidOn: payment.paidOn, coversUntil: payment.coversUntil, notes: payment.notes, voided: payment.voidedAt !== null, canVoid: isLast,
  }));
}

/** Lo que ve un cliente de su propio plan: sin las notas privadas de quien le da el servicio. */
export async function ownPlan(organizationId: string) {
  const [row] = await getDb().select({ subscription: saasSubscription, plan: saasPlan }).from(saasSubscription)
    .innerJoin(saasPlan, eq(saasPlan.id, saasSubscription.planId)).where(eq(saasSubscription.organizationId, organizationId)).limit(1);
  if (!row) return null;
  const { subscription, plan } = row;
  const [date, usuarios, contactos, propiedades, payments] = await Promise.all([today(), countUsage(organizationId, "usuarios"), countUsage(organizationId, "contactos"), countUsage(organizationId, "propiedades"), listPayments(organizationId, 24)]);
  return {
    planName: plan.name, description: plan.description, priceCents: subscription.priceCents, currency: subscription.currency, period: subscription.period,
    ...subscriptionState(subscription, date),
    usage: { usuarios, contactos, propiedades }, limits: toPlan(plan, 0).limits,
    payments: payments.filter((item) => !item.voided).map(({ id, amountCents, currency, method, paidOn, coversUntil }) => ({ id, amountCents, currency, method, paidOn, coversUntil })),
  };
}
export type OwnPlan = NonNullable<Awaited<ReturnType<typeof ownPlan>>>;

export async function hasPlan(organizationId: string): Promise<boolean> {
  const [row] = await getDb().select({ id: saasSubscription.planId }).from(saasSubscription).where(eq(saasSubscription.organizationId, organizationId)).limit(1);
  return Boolean(row);
}
