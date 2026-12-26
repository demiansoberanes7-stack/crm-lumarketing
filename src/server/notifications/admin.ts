import { and, desc, eq, gte, inArray, or, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { eventDefinition, isEventType, type EventType, type RuleInput, type Scope } from "@/lib/notifications/catalog";
import { describeRule } from "@/lib/notifications/describe";
import type { SessionContext } from "@/lib/auth/session";
import { primaryInstance } from "@/server/auth/on-signup";
import { ensureNotificationDefaults } from "./defaults";
import { matches } from "./engine";
import { pickRecipients } from "./recipients";
import { kickNotifications } from "./worker";

type Person = Pick<SessionContext, "organizationId" | "userId">;
const { alertRule: rule, notificationGroup: group, notificationGroupMember: groupMember, notification, notificationDelivery: delivery, appEvent } = schema;

export class NotificationRuleError extends Error {
  constructor(readonly status: 403 | 404 | 409 | 422, message: string) { super(message); }
}

/**
 * Administrar un negocio no da acceso a los avisos de la plataforma: esos son
 * solo del dueño de la instancia y solo desde el negocio principal.
 */
export async function visibleScopes(person: Person): Promise<Scope[]> {
  const primary = await primaryInstance();
  return primary?.ownerUserId === person.userId && primary.organizationId === person.organizationId ? ["empresa", "plataforma"] : ["empresa"];
}

async function people(organizationId: string) {
  return getDb().select({ userId: schema.member.userId, role: schema.member.role, name: schema.user.name }).from(schema.member)
    .innerJoin(schema.user, eq(schema.user.id, schema.member.userId))
    .where(eq(schema.member.organizationId, organizationId)).orderBy(schema.user.name);
}

export async function listGroups(organizationId: string) {
  const [groups, members] = await Promise.all([
    getDb().select({ id: group.id, name: group.name, systemKey: group.systemKey }).from(group).where(scoped(group.organizationId, organizationId)).orderBy(group.name),
    // Quien salió del equipo deja de contar aunque su fila siga ahí.
    getDb().select({ groupId: groupMember.groupId, userId: groupMember.userId }).from(groupMember)
      .innerJoin(schema.member, and(eq(schema.member.userId, groupMember.userId), eq(schema.member.organizationId, groupMember.organizationId)))
      .where(scoped(groupMember.organizationId, organizationId)),
  ]);
  return groups.map((item) => ({ ...item, userIds: members.filter((row) => row.groupId === item.id).map((row) => row.userId) }));
}

const names = (groups: { id: string; name: string }[], team: { userId: string; name: string }[]) => ({
  groups: Object.fromEntries(groups.map((item) => [item.id, item.name])),
  users: Object.fromEntries(team.map((item) => [item.userId, item.name])),
});

export async function rulesOverview(person: Person) {
  await ensureNotificationDefaults(person.organizationId);
  const scopes = await visibleScopes(person);
  const [rules, groups, team] = await Promise.all([
    getDb().select().from(rule).where(scoped(rule.organizationId, person.organizationId, inArray(rule.scope, scopes))).orderBy(rule.createdAt, rule.name),
    listGroups(person.organizationId),
    people(person.organizationId),
  ]);
  const known = names(groups, team);
  return {
    rules: rules.filter((item) => isEventType(item.eventType)).map((item) => ({ ...item, summary: describeRule(item as RuleInput, known) })),
    groups, team, scopes,
  };
}

async function checkRule(person: Person, input: RuleInput): Promise<Scope> {
  const { scope } = eventDefinition(input.eventType);
  if (!(await visibleScopes(person)).includes(scope)) throw new NotificationRuleError(403, "Ese evento es de la plataforma y solo lo configura el dueño de la instancia.");
  const [groups, team] = await Promise.all([listGroups(person.organizationId), people(person.organizationId)]);
  if (input.recipients.groupIds.some((id) => !groups.some((item) => item.id === id))) throw new NotificationRuleError(422, "Uno de los grupos elegidos ya no existe.");
  if (input.recipients.userIds.some((id) => !team.some((item) => item.userId === id))) throw new NotificationRuleError(422, "Una de las personas elegidas ya no está en el equipo.");
  return scope;
}

export async function createRule(person: Person, input: RuleInput): Promise<string> {
  const scope = await checkRule(person, input);
  const id = newId("alertRule");
  await getDb().insert(rule).values({ ...input, id, scope, organizationId: person.organizationId, createdBy: person.userId, updatedBy: person.userId });
  return id;
}

async function findRule(person: Person, id: string) {
  const [found] = await getDb().select().from(rule)
    .where(scoped(rule.organizationId, person.organizationId, eq(rule.id, id), inArray(rule.scope, await visibleScopes(person)))).limit(1);
  if (!found) throw new NotificationRuleError(404, "Regla no encontrada");
  return found;
}

export async function updateRule(person: Person, id: string, input: RuleInput): Promise<void> {
  const current = await findRule(person, id);
  // La regla de fábrica está ligada a su evento: con otro evento volvería a crearse.
  if (current.systemKey && current.eventType !== input.eventType) throw new NotificationRuleError(422, "El evento de una regla incluida no se puede cambiar. Crea una regla nueva.");
  const scope = await checkRule(person, input);
  await getDb().update(rule).set({ ...input, scope, updatedBy: person.userId, updatedAt: new Date() }).where(scoped(rule.organizationId, person.organizationId, eq(rule.id, id)));
}

export async function setRuleActive(person: Person, id: string, active: boolean): Promise<void> {
  await findRule(person, id);
  await getDb().update(rule).set({ active, updatedBy: person.userId, updatedAt: new Date() }).where(scoped(rule.organizationId, person.organizationId, eq(rule.id, id)));
}

export async function deleteRule(person: Person, id: string): Promise<void> {
  const current = await findRule(person, id);
  if (current.systemKey) throw new NotificationRuleError(422, "Las reglas incluidas se apagan, no se borran.");
  await getDb().delete(rule).where(scoped(rule.organizationId, person.organizationId, eq(rule.id, id)));
}

const PREVIEW_DAYS = 7;
/** Qué haría la regla, sin guardarla ni avisar a nadie. */
export async function previewRule(person: Person, input: RuleInput) {
  const scope = await checkRule(person, input);
  const [groups, team] = await Promise.all([listGroups(person.organizationId), people(person.organizationId)]);
  const threshold = eventDefinition(input.eventType).threshold !== undefined;
  const events = threshold ? [] : await getDb().select({ data: appEvent.data }).from(appEvent)
    .where(scoped(appEvent.organizationId, person.organizationId, eq(appEvent.type, input.eventType), eq(appEvent.scope, scope),
      gte(appEvent.createdAt, new Date(Date.now() - PREVIEW_DAYS * 86_400_000))))
    .orderBy(desc(appEvent.createdAt)).limit(1000);
  const fixed = scope === "plataforma" ? [person.userId] : input.recipients.admins || input.recipients.groupIds.length > 0 || input.recipients.userIds.length > 0
    ? pickRecipients({
        recipients: { ...input.recipients, responsible: false }, team, actorUserId: null,
        groupMembers: groups.filter((item) => input.recipients.groupIds.includes(item.id)).flatMap((item) => item.userIds),
        subject: { label: "", href: null, contactId: null, owners: [], open: true },
      })
    : [];
  return {
    summary: describeRule(input, names(groups, team)),
    recipients: fixed.map((id) => team.find((item) => item.userId === id)?.name ?? "").filter(Boolean),
    includesResponsible: scope === "empresa" && input.recipients.responsible,
    /** `null`: los eventos por tiempo no tienen un historial con el que comparar. */
    matchedEvents: threshold ? null : events.filter((event) => matches(input.conditions, input.match, event.data)).length,
    days: PREVIEW_DAYS,
  };
}

const isUnique = (error: unknown): boolean => {
  const value = error as { code?: string; cause?: unknown } | null;
  return value?.code === "23505" || (value?.cause ? isUnique(value.cause) : false);
};

export async function saveGroup(organizationId: string, id: string | null, input: { name: string; userIds: string[] }): Promise<string> {
  const team = await people(organizationId);
  if (input.userIds.some((userId) => !team.some((item) => item.userId === userId))) throw new NotificationRuleError(422, "Una de las personas elegidas ya no está en el equipo.");
  const groupId = id ?? newId("notificationGroup");
  try {
    await getDb().transaction(async (tx) => {
      if (id) {
        const updated = await tx.update(group).set({ name: input.name, updatedAt: new Date() }).where(scoped(group.organizationId, organizationId, eq(group.id, id))).returning({ id: group.id });
        if (updated.length === 0) throw new NotificationRuleError(404, "Grupo no encontrado");
        await tx.delete(groupMember).where(scoped(groupMember.organizationId, organizationId, eq(groupMember.groupId, id)));
      } else {
        await tx.insert(group).values({ id: groupId, organizationId, name: input.name });
      }
      const userIds = [...new Set(input.userIds)];
      if (userIds.length > 0) await tx.insert(groupMember).values(userIds.map((userId) => ({ groupId, userId, organizationId })));
    });
  } catch (error) {
    if (isUnique(error)) throw new NotificationRuleError(409, "Ya existe un grupo con ese nombre.");
    throw error;
  }
  return groupId;
}

export async function deleteGroup(organizationId: string, id: string): Promise<void> {
  const [found] = await getDb().select({ systemKey: group.systemKey }).from(group).where(scoped(group.organizationId, organizationId, eq(group.id, id))).limit(1);
  if (!found) throw new NotificationRuleError(404, "Grupo no encontrado");
  if (found.systemKey) throw new NotificationRuleError(422, "Los grupos incluidos no se borran; puedes dejarlos sin personas.");
  const [used] = await getDb().select({ name: rule.name }).from(rule)
    .where(scoped(rule.organizationId, organizationId, sql`${rule.recipients}->'groupIds' ? ${id}`)).limit(1);
  if (used) throw new NotificationRuleError(409, `La regla «${used.name}» usa este grupo. Quítalo de ahí primero.`);
  await getDb().delete(group).where(scoped(group.organizationId, organizationId, eq(group.id, id)));
}

/** Historial de envíos y de eventos que el motor no pudo procesar. */
export async function notificationHistory(person: Person, filters: { status?: string; limit: number }) {
  const scopes = await visibleScopes(person);
  const status = filters.status as typeof delivery.$inferSelect.status | undefined;
  const [deliveries, failedEvents] = await Promise.all([
    getDb().select({
      id: delivery.id, status: delivery.status, channel: delivery.channel, attempts: delivery.attempts, lastError: delivery.lastError,
      nextAttemptAt: delivery.nextAttemptAt, createdAt: delivery.createdAt, sentAt: delivery.sentAt,
      title: notification.title, priority: notification.priority, module: notification.module, occurrences: notification.occurrences,
      readAt: notification.readAt, userName: schema.user.name, ruleName: rule.name,
    }).from(delivery)
      .innerJoin(notification, eq(notification.id, delivery.notificationId))
      .innerJoin(schema.user, eq(schema.user.id, notification.userId))
      .leftJoin(rule, eq(rule.id, notification.ruleId))
      .where(scoped(delivery.organizationId, person.organizationId, inArray(notification.scope, scopes), status ? eq(delivery.status, status) : undefined))
      .orderBy(desc(delivery.createdAt), desc(delivery.id)).limit(filters.limit),
    getDb().select({ id: appEvent.id, type: appEvent.type, attempts: appEvent.attempts, lastError: appEvent.lastError, createdAt: appEvent.createdAt }).from(appEvent)
      .where(scoped(appEvent.organizationId, person.organizationId, inArray(appEvent.scope, scopes), eq(appEvent.status, "failed")))
      .orderBy(desc(appEvent.createdAt)).limit(20),
  ]);
  return {
    deliveries,
    failedEvents: failedEvents.map((event) => ({ ...event, label: isEventType(event.type) ? eventDefinition(event.type as EventType).label : event.type })),
  };
}

/** Vuelve a intentar una entrega o un evento que agotó sus intentos. */
export async function retryFailed(person: Person, id: string): Promise<void> {
  const scopes = await visibleScopes(person);
  const now = new Date();
  const [events, deliveries] = await Promise.all([
    getDb().update(appEvent).set({ status: "pending", attempts: 0, runAt: now })
      .where(scoped(appEvent.organizationId, person.organizationId, eq(appEvent.id, id), inArray(appEvent.scope, scopes), eq(appEvent.status, "failed"))).returning({ id: appEvent.id }),
    getDb().update(delivery).set({ status: "RETRYING", attempts: 0, nextAttemptAt: now })
      .where(scoped(delivery.organizationId, person.organizationId, eq(delivery.id, id), eq(delivery.status, "FAILED"),
        inArray(delivery.notificationId, getDb().select({ id: notification.id }).from(notification)
          .where(scoped(notification.organizationId, person.organizationId, or(...scopes.map((scope) => eq(notification.scope, scope)))))))).returning({ id: delivery.id }),
  ]);
  if (events.length + deliveries.length === 0) throw new NotificationRuleError(404, "No hay nada que reintentar");
  kickNotifications();
}
