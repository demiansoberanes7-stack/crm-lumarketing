import { notifySoon } from "@/server/notifications/events";
import { createHmac, timingSafeEqual } from "node:crypto";
import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { getEnv } from "@/lib/env";
import type { SessionContext } from "@/lib/auth/session";
import { canManageTeam } from "@/lib/auth/team-roles";
import { closesCycle, matchConcept, MAX_ENTRY_MINUTES, projectFinance, type ControlAction, type DeliveryStatus } from "@/lib/project-control";
import { businessToday } from "@/server/business-settings";
import { createExpense, createPayment, deleteExpense, deletePayment } from "@/server/finances/service";
import { ProjectError } from "./errors";
import { removeClientNote, setShare, shareOf } from "./progress";

const { projectSubtask, projectTaskDependency, projectTimeEntry, projectBudget, projectDelivery, projectSurvey, projectTask, project, expense } = schema;

/* El enlace del cliente se calcula; así no hay un secreto guardado que se pueda filtrar. */
const sign = (id: string) => createHmac("sha256", getEnv().BETTER_AUTH_SECRET).update(`entrega:${id}`).digest("base64url").slice(0, 32);
export const deliveryToken = (id: string) => `${id}.${sign(id)}`;
export function deliveryIdFrom(token: string): string | null {
  const [id = "", signature = ""] = token.split(".");
  const expected = Buffer.from(sign(id));
  const given = Buffer.from(signature);
  return id && given.length === expected.length && timingSafeEqual(given, expected) ? id : null;
}

/** Tareas sin terminar que esta espera. */
export async function pendingDependencies(organizationId: string, taskId: string): Promise<string[]> {
  const rows = await getDb().select({ title: projectTask.title }).from(projectTaskDependency)
    .innerJoin(projectTask, eq(projectTask.id, projectTaskDependency.dependsOnId))
    .where(scoped(projectTaskDependency.organizationId, organizationId, and(eq(projectTaskDependency.taskId, taskId), ne(projectTask.estado, "terminado"))));
  return rows.map((row) => row.title);
}

export async function getControl(session: SessionContext, projectId: string) {
  const db = getDb();
  const org = session.organizationId;
  const manager = canManageTeam(session.role);
  const ofProject = scoped(projectTask.organizationId, org, eq(projectTask.projectId, projectId));
  const taskIds = db.select({ id: projectTask.id }).from(projectTask).where(ofProject);
  const [subtasks, dependencies, entries, running, deliveries, [survey], share] = await Promise.all([
    db.select({ id: projectSubtask.id, taskId: projectSubtask.taskId, title: projectSubtask.title, done: projectSubtask.done }).from(projectSubtask)
      .where(scoped(projectSubtask.organizationId, org, inArray(projectSubtask.taskId, taskIds))).orderBy(asc(projectSubtask.createdAt), asc(projectSubtask.id)),
    db.select({ taskId: projectTaskDependency.taskId, dependsOnId: projectTaskDependency.dependsOnId }).from(projectTaskDependency)
      .where(scoped(projectTaskDependency.organizationId, org, inArray(projectTaskDependency.taskId, taskIds))),
    db.select({ id: projectTimeEntry.id, taskId: projectTimeEntry.taskId, userId: projectTimeEntry.userId, name: schema.user.name, minutes: projectTimeEntry.minutes, startedAt: projectTimeEntry.startedAt, note: projectTimeEntry.note })
      .from(projectTimeEntry).leftJoin(schema.user, eq(schema.user.id, projectTimeEntry.userId))
      // Un asesor lleva sus horas, no las del equipo.
      .where(scoped(projectTimeEntry.organizationId, org, and(eq(projectTimeEntry.projectId, projectId), sql`${projectTimeEntry.endedAt} is not null`, manager ? undefined : eq(projectTimeEntry.userId, session.userId))))
      .orderBy(desc(projectTimeEntry.startedAt)),
    db.select({ projectId: projectTimeEntry.projectId, projectName: project.name, taskId: projectTimeEntry.taskId, startedAt: projectTimeEntry.startedAt }).from(projectTimeEntry)
      .innerJoin(project, eq(project.id, projectTimeEntry.projectId))
      .where(scoped(projectTimeEntry.organizationId, org, and(eq(projectTimeEntry.userId, session.userId), isNull(projectTimeEntry.endedAt)))).limit(1),
    db.select().from(projectDelivery).where(scoped(projectDelivery.organizationId, org, eq(projectDelivery.projectId, projectId))).orderBy(desc(projectDelivery.createdAt)),
    db.select().from(projectSurvey).where(scoped(projectSurvey.organizationId, org, eq(projectSurvey.projectId, projectId))).limit(1),
    shareOf(org, projectId),
  ]);
  const base = getEnv().APP_BASE_URL;
  return {
    manager, userId: session.userId, share, subtasks, dependencies, entries, running: running[0] ?? null,
    deliveries: deliveries.map((row) => ({
      id: row.id, title: row.title, note: row.note, link: row.link, status: row.status as DeliveryStatus, createdAt: row.createdAt,
      respondedAt: row.respondedAt, responderName: row.responderName, comment: row.responseComment, byClient: row.responseSource === "cliente",
      url: new URL(`/entrega/${deliveryToken(row.id)}`, base).toString(),
    })),
    survey: survey ? { quality: survey.quality, timing: survey.timing, attention: survey.attention, communication: survey.communication, overall: survey.overall, comment: survey.comment, answeredAt: survey.answeredAt } : null,
    finance: manager ? await financeOf(org, projectId) : null,
  };
}

/** Las cuentas por cobrar en pesos del proyecto: las suyas y las de sus cotizaciones. */
const linkedCharges = (org: string, projectId: string) => getDb()
  .select({ id: schema.charge.id, concept: schema.charge.concept, status: schema.charge.status, totalCents: schema.charge.totalAmount, paidCents: schema.charge.paidAmount }).from(schema.charge)
  .leftJoin(schema.projectQuote, and(eq(schema.projectQuote.quoteId, schema.charge.quoteId), eq(schema.projectQuote.organizationId, org), eq(schema.projectQuote.projectId, projectId)))
  .where(scoped(schema.charge.organizationId, org, and(eq(schema.charge.currency, "MXN"), or(eq(schema.charge.projectId, projectId), isNotNull(schema.projectQuote.id)))));

async function financeOf(org: string, projectId: string) {
  const db = getDb();
  const { payment } = schema;
  const quotes = db.select({ id: schema.projectQuote.quoteId }).from(schema.projectQuote).where(scoped(schema.projectQuote.organizationId, org, eq(schema.projectQuote.projectId, projectId)));
  const charges = await linkedCharges(org, projectId);
  const chargeIds = charges.map((row) => row.id);
  const [[agreed], incomes, expenses, [time], [budget]] = await Promise.all([
    db.select({
      cents: sql<number>`coalesce(sum(${schema.quote.total}) filter (where ${schema.quote.currency} = 'MXN'), 0)`.mapWith(Number),
      foreign: sql<number>`count(*) filter (where ${schema.quote.currency} <> 'MXN')`.mapWith(Number),
    }).from(schema.quote).where(scoped(schema.quote.organizationId, org, and(inArray(schema.quote.id, quotes), eq(schema.quote.status, "accepted")))),
    db.select({ id: payment.id, chargeId: payment.chargeId, projectId: payment.projectId, description: payment.referencia, method: payment.metodo, amountCents: payment.monto, at: payment.fecha }).from(payment)
      .where(scoped(payment.organizationId, org, eq(payment.currency, "MXN"), or(eq(payment.projectId, projectId), chargeIds.length ? inArray(payment.chargeId, chargeIds) : undefined))).orderBy(desc(payment.fecha)),
    db.select({ id: expense.id, description: expense.descripcion, kind: expense.categoria, amountCents: expense.monto, at: expense.fecha }).from(expense)
      .where(scoped(expense.organizationId, org, eq(expense.currency, "MXN"), eq(expense.projectId, projectId))).orderBy(desc(expense.fecha)),
    db.select({ minutes: sql<number>`coalesce(sum(${projectTimeEntry.minutes}), 0)`.mapWith(Number) }).from(projectTimeEntry).where(scoped(projectTimeEntry.organizationId, org, eq(projectTimeEntry.projectId, projectId))),
    db.select().from(projectBudget).where(scoped(projectBudget.organizationId, org, eq(projectBudget.projectId, projectId))).limit(1),
  ]);
  // El abono a una cotización ligada ya está en lo pagado de su cuenta: solo se suma aparte lo que no pasó por ella.
  const direct = incomes.filter((row) => !row.chargeId || !chargeIds.includes(row.chargeId));
  const total = (values: number[]) => values.reduce((sum, value) => sum + Number(value), 0);
  return {
    ...projectFinance({
      agreedCents: agreed!.cents, collectedCents: total(charges.map((row) => row.paidCents)) + total(direct.map((row) => row.amountCents)), expenseCents: total(expenses.map((row) => row.amountCents)),
      minutes: time!.minutes, budgetMinutes: budget?.minutes ?? null, hourlyCostCents: budget?.hourlyCostCents ?? null, budgetCents: budget?.amountCents ?? null,
    }),
    foreignQuotes: agreed!.foreign, expenses,
    incomes: incomes.map((row) => ({ id: row.id, description: row.description || charges.find((charge) => charge.id === row.chargeId)?.concept || "Pago", method: row.method, amountCents: Number(row.amountCents), at: row.at, own: row.projectId === projectId })),
    openCharges: charges.filter((row) => row.status !== "cancelado" && row.totalCents > row.paidCents).map((row) => ({ id: row.id, concept: row.concept, pendingCents: row.totalCents - row.paidCents })),
  };
}

/** Sin día elegido es hoy en el día del negocio: de noche, el día UTC ya es mañana y caería en otro mes del balance. */
const movementDate = async (org: string, date?: string) => new Date(date ?? `${await businessToday(org)}T12:00:00Z`);

const MANAGER_ONLY = new Set<ControlAction["action"]>(["budget.set", "expense.add", "expense.remove", "income.add", "income.remove"]);

export async function runControl(session: SessionContext, projectId: string, input: ControlAction): Promise<void> {
  const db = getDb();
  const org = session.organizationId;
  const manager = canManageTeam(session.role);
  if (MANAGER_ONLY.has(input.action) && !manager) throw new ProjectError(403, "Solo administración ve y cambia el dinero del proyecto.");
  if ("taskId" in input && input.taskId) await requireTasks(org, projectId, [input.taskId]);
  const ownTasks = db.select({ id: projectTask.id }).from(projectTask).where(scoped(projectTask.organizationId, org, eq(projectTask.projectId, projectId)));
  const now = new Date();

  switch (input.action) {
    case "subtask.add": {
      const [{ total }] = await db.select({ total: sql<number>`count(*)`.mapWith(Number) }).from(projectSubtask).where(scoped(projectSubtask.organizationId, org, eq(projectSubtask.taskId, input.taskId))) as [{ total: number }];
      if (total >= 50) throw new ProjectError(422, "Una tarea admite hasta 50 subtareas.");
      await db.insert(projectSubtask).values({ id: newId("projectSubtask"), organizationId: org, taskId: input.taskId, title: input.title, createdAt: now });
      return;
    }
    case "subtask.set":
      found(await db.update(projectSubtask).set({ done: input.done }).where(scoped(projectSubtask.organizationId, org, and(eq(projectSubtask.id, input.id), inArray(projectSubtask.taskId, ownTasks)))).returning({ id: projectSubtask.id }));
      return;
    case "subtask.remove":
      found(await db.delete(projectSubtask).where(scoped(projectSubtask.organizationId, org, and(eq(projectSubtask.id, input.id), inArray(projectSubtask.taskId, ownTasks)))).returning({ id: projectSubtask.id }));
      return;
    case "dependency.add":
      await requireTasks(org, projectId, [input.dependsOnId]);
      // El candado evita que dos personas cierren un círculo al mismo tiempo.
      await db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`dependencias:${projectId}`}))`);
        const edges = await tx.select({ taskId: projectTaskDependency.taskId, dependsOnId: projectTaskDependency.dependsOnId }).from(projectTaskDependency)
          .where(scoped(projectTaskDependency.organizationId, org, inArray(projectTaskDependency.taskId, ownTasks)));
        if (closesCycle(edges, input.taskId, input.dependsOnId)) throw new ProjectError(422, "No se puede: las dos tareas terminarían esperándose una a la otra.");
        await tx.insert(projectTaskDependency).values({ organizationId: org, taskId: input.taskId, dependsOnId: input.dependsOnId }).onConflictDoNothing();
      });
      return;
    case "dependency.remove":
      await db.delete(projectTaskDependency).where(scoped(projectTaskDependency.organizationId, org, and(eq(projectTaskDependency.taskId, input.taskId), eq(projectTaskDependency.dependsOnId, input.dependsOnId))));
      return;
    case "timer.start": {
      const started = await db.insert(projectTimeEntry).values({ id: newId("projectTimeEntry"), organizationId: org, projectId, taskId: input.taskId, userId: session.userId, startedAt: now, createdAt: now })
        .onConflictDoNothing().returning({ id: projectTimeEntry.id });
      if (!started.length) throw new ProjectError(409, "Ya tienes un cronómetro corriendo. Detenlo antes de empezar otro.");
      return;
    }
    case "timer.stop": {
      const [running] = await db.select().from(projectTimeEntry).where(scoped(projectTimeEntry.organizationId, org, and(eq(projectTimeEntry.userId, session.userId), isNull(projectTimeEntry.endedAt)))).limit(1);
      if (!running) throw new ProjectError(404, "No tienes un cronómetro corriendo.");
      const minutes = Math.min(MAX_ENTRY_MINUTES, Math.max(1, Math.round((now.getTime() - running.startedAt.getTime()) / 60_000)));
      await db.update(projectTimeEntry).set({ endedAt: now, minutes, note: input.note || null }).where(scoped(projectTimeEntry.organizationId, org, and(eq(projectTimeEntry.id, running.id), isNull(projectTimeEntry.endedAt))));
      return;
    }
    case "time.add": {
      const startedAt = new Date(input.date);
      if (startedAt.getTime() > now.getTime() + 86_400_000) throw new ProjectError(422, "Las horas se registran cuando ya se trabajaron.");
      await db.insert(projectTimeEntry).values({ id: newId("projectTimeEntry"), organizationId: org, projectId, taskId: input.taskId, userId: session.userId, startedAt, endedAt: new Date(startedAt.getTime() + input.minutes * 60_000), minutes: input.minutes, note: input.note || null, createdAt: now });
      return;
    }
    case "time.remove":
      found(await db.delete(projectTimeEntry).where(scoped(projectTimeEntry.organizationId, org, and(eq(projectTimeEntry.id, input.id), eq(projectTimeEntry.projectId, projectId), manager ? undefined : eq(projectTimeEntry.userId, session.userId)))).returning({ id: projectTimeEntry.id }));
      return;
    case "budget.set": {
      const values = { amountCents: input.amountCents, minutes: input.minutes, hourlyCostCents: input.hourlyCostCents, updatedAt: now };
      await db.insert(projectBudget).values({ projectId, organizationId: org, ...values }).onConflictDoUpdate({ target: projectBudget.projectId, set: values });
      return;
    }
    case "expense.add": {
      const used = await db.selectDistinct({ kind: expense.categoria }).from(expense).where(scoped(expense.organizationId, org, eq(expense.projectId, projectId)));
      // Un solo gasto: el mismo que ve Crédito y Balance.
      await createExpense(org, { descripcion: input.description, categoria: matchConcept(input.kind, used.map((row) => row.kind)), monto: input.amountCents, metodo: "Sin especificar", projectId, fecha: await movementDate(org, input.date) }, session.userId);
      return;
    }
    case "expense.remove": {
      found(await db.select({ id: expense.id }).from(expense).where(scoped(expense.organizationId, org, and(eq(expense.id, input.id), eq(expense.projectId, projectId)))));
      await deleteExpense(org, input.id);
      return;
    }
    case "income.add": {
      // Un solo pago: el mismo que suma el balance general.
      const [owner] = await db.select({ contactId: project.contactId, supplierId: project.supplierId }).from(project).where(scoped(project.organizationId, org, eq(project.id, projectId))).limit(1);
      if (input.chargeId) {
        const charge = (await linkedCharges(org, projectId)).find((row) => row.id === input.chargeId);
        if (!charge || charge.status === "cancelado") throw new ProjectError(422, "Esa cotización ya no tiene saldo por cobrar.");
        if (input.amountCents > charge.totalCents - charge.paidCents) throw new ProjectError(422, "El ingreso es mayor que lo que falta por cobrar de esa cotización.");
      }
      await createPayment(org, {
        chargeId: input.chargeId ?? undefined, contactId: owner?.contactId ?? undefined, supplierId: owner?.contactId ? undefined : owner?.supplierId ?? undefined,
        monto: input.amountCents, metodo: input.method, referencia: input.description, projectId, fecha: await movementDate(org, input.date),
      }, session.userId);
      return;
    }
    case "income.remove": {
      const { payment } = schema;
      found(await db.select({ id: payment.id }).from(payment).where(scoped(payment.organizationId, org, and(eq(payment.id, input.id), eq(payment.projectId, projectId)))));
      await deletePayment(org, input.id);
      return;
    }
    case "delivery.add":
      await db.insert(projectDelivery).values({ id: newId("projectDelivery"), organizationId: org, projectId, title: input.title, note: input.note || null, link: input.link || null, createdBy: session.userId, createdAt: now });
      return;
    case "share.set":
      await setShare(org, projectId, session.userId, input.active);
      return;
    case "note.remove":
      if (!manager) throw new ProjectError(403, "Solo administración puede borrar una nota del cliente.");
      await removeClientNote(org, projectId, input.id);
      return;
    case "delivery.respond":
      await respondDelivery(org, input.id, { status: input.status, name: null, comment: input.comment, source: "equipo", projectId });
  }
}

const found = (rows: unknown[]) => { if (!rows.length) throw new ProjectError(404, "Ese registro ya no existe. Actualiza la pantalla."); };

async function requireTasks(org: string, projectId: string, ids: string[]): Promise<void> {
  const rows = await getDb().select({ id: projectTask.id }).from(projectTask).where(scoped(projectTask.organizationId, org, and(eq(projectTask.projectId, projectId), inArray(projectTask.id, ids))));
  if (rows.length !== ids.length) throw new ProjectError(404, "Esa tarea no es de este proyecto.");
}

/** La respuesta a una entrega es definitiva: una corrección lleva a otra entrega, y queda el historial. */
export async function respondDelivery(org: string, id: string, input: { status: "aceptada" | "correcciones"; name: string | null; comment?: string; source: "cliente" | "equipo"; projectId?: string }): Promise<void> {
  const saved = await getDb().update(projectDelivery).set({ status: input.status, respondedAt: new Date(), responderName: input.name, responseComment: input.comment || null, responseSource: input.source })
    .where(scoped(projectDelivery.organizationId, org, and(eq(projectDelivery.id, id), eq(projectDelivery.status, "en_revision"), input.projectId ? eq(projectDelivery.projectId, input.projectId) : undefined))).returning({ id: projectDelivery.id });
  if (!saved.length) throw new ProjectError(409, "Esta entrega ya tiene respuesta.");
}

/** Lo que ve el cliente en su enlace: nada de costos, tareas ni personas del equipo. */
export async function publicDelivery(token: string) {
  const id = deliveryIdFrom(token);
  if (!id) return null;
  const [row] = await getDb().select({
    id: projectDelivery.id, organizationId: projectDelivery.organizationId, projectId: projectDelivery.projectId, title: projectDelivery.title, note: projectDelivery.note, link: projectDelivery.link,
    status: projectDelivery.status, createdAt: projectDelivery.createdAt, projectName: project.name, businessName: schema.organization.name, contactId: project.contactId, responsibleUserId: project.assignedUserId,
    surveyed: sql<boolean>`exists (select 1 from project_survey s where s.project_id = ${project.id})`,
  }).from(projectDelivery).innerJoin(project, eq(project.id, projectDelivery.projectId)).innerJoin(schema.organization, eq(schema.organization.id, projectDelivery.organizationId))
    .where(eq(projectDelivery.id, id)).limit(1);
  return row ?? null;
}

export async function saveSurvey(delivery: NonNullable<Awaited<ReturnType<typeof publicDelivery>>>, answers: { quality: number; timing: number; attention: number; communication: number; overall: number; comment?: string }): Promise<void> {
  if (delivery.status !== "aceptada") throw new ProjectError(409, "Primero acepta la entrega.");
  const { comment, ...scores } = answers;
  const saved = await getDb().insert(projectSurvey).values({ projectId: delivery.projectId, organizationId: delivery.organizationId, contactId: delivery.contactId, responsibleUserId: delivery.responsibleUserId, ...scores, comment: comment || null, answeredAt: new Date() })
    .onConflictDoNothing().returning({ id: projectSurvey.projectId });
  if (!saved.length) throw new ProjectError(409, "Esta encuesta ya se contestó. ¡Gracias!");
  notifySoon(delivery.organizationId, "survey.answered");
}
