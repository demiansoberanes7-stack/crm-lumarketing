import { and, asc, count, desc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { fillText, DEFAULT_PREFERENCES, eventDefinition, isEventType, priorityRank, type EventType, type NotificationPreferences, type NotificationSchedule, type Priority, type RuleCondition } from "@/lib/notifications/catalog";
import { humanMinutes } from "@/lib/notifications/describe";
import { nextAllowed } from "@/lib/notifications/schedule";
import { getBusinessSettings } from "@/server/business-settings";
import { ensureNotificationDefaults } from "./defaults";
import { eventData } from "./events";
import { DEFAULT_PUSH, pushPreferenceSchema, wantsPush } from "@/lib/notifications/push";
import { emailWanted } from "./email";
import { pushEnabled } from "./push";
import { resolveRecipients } from "./recipients";
import { composeTitle, loadSubject, type Subject } from "./subjects";

export const MAX_ATTEMPTS = 5;
const BATCH = 50;
const COUNT_LIMIT = 1000;
const backoff = (attempts: number) => Math.min(30 * 60_000, 15_000 * 4 ** (attempts - 1));

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];
type EventRow = typeof schema.appEvent.$inferSelect;
type RuleRow = typeof schema.alertRule.$inferSelect;
type Data = Record<string, string | number | boolean | null>;

export function matches(conditions: RuleCondition[], match: "all" | "any", data: Data): boolean {
  if (conditions.length === 0) return true;
  const test = ({ field, operator, value }: RuleCondition) => {
    const actual = data[field];
    // Sin el dato no se afirma nada: ni «es distinto de».
    if (actual === undefined || actual === null) return false;
    if (typeof value === "number") {
      const number = Number(actual);
      return { eq: number === value, ne: number !== value, gt: number > value, gte: number >= value, lt: number < value, lte: number <= value }[operator];
    }
    const same = String(actual).toLocaleLowerCase("es") === value.toLocaleLowerCase("es");
    return operator === "ne" ? !same : operator === "eq" && same;
  };
  return match === "any" ? conditions.some(test) : conditions.every(test);
}

/** Primer momento que respeta el horario de la regla y el de la persona. */
export function deliverAt(now: Date, timeZone: string, rule: NotificationSchedule | null, person: NotificationSchedule | null, personZone = timeZone): Date {
  let at = now;
  for (let step = 0; step < 14; step++) {
    const next = nextAllowed(person, nextAllowed(rule, at, timeZone), personZone);
    if (next.getTime() === at.getTime()) return at;
    at = next;
  }
  // Horarios que nunca coinciden: manda el de la persona.
  return nextAllowed(person, now, personZone);
}

/** Lo que cada persona silenció. Una crítica nunca se silencia. */
export function wants(preferences: NotificationPreferences, module: string, priority: Priority, event = ""): boolean {
  if (priority === "critica") return true;
  return priorityRank(priority) >= priorityRank(preferences.minPriority) && !(preferences.mutedModules as string[]).includes(module) && !(preferences.mutedEvents as string[]).includes(event);
}

function bodyFor(rule: RuleRow, subject: Subject, repeated: number): string | null {
  const parts = [
    subject.detail,
    rule.thresholdMinutes && rule.eventType === "conversation.unanswered" ? `Lleva más de ${humanMinutes(rule.thresholdMinutes)} sin respuesta.` : null,
    rule.minCount > 1 && rule.windowMinutes ? `${repeated} veces en ${humanMinutes(rule.windowMinutes)}.` : null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ").slice(0, 500) : null;
}

async function applyRule(tx: Tx, rule: RuleRow, event: EventRow & { type: EventType }, data: Data, subject: Subject, now: Date): Promise<void> {
  const { organizationId } = event;
  if (!matches(rule.conditions, rule.match, data)) return;

  let repeated = 1;
  if (rule.minCount > 1 && rule.windowMinutes) {
    const recent = await tx.select({ id: schema.appEvent.id, data: schema.appEvent.data }).from(schema.appEvent)
      .where(scoped(schema.appEvent.organizationId, organizationId,
        eq(schema.appEvent.type, event.type),
        gte(schema.appEvent.createdAt, new Date(event.createdAt.getTime() - rule.windowMinutes * 60_000)),
        // +1 ms: la base guarda microsegundos y `Date` no; sin él, el propio evento quedaba fuera.
        lte(schema.appEvent.createdAt, new Date(event.createdAt.getTime() + 1))))
      .orderBy(desc(schema.appEvent.createdAt)).limit(COUNT_LIMIT);
    repeated = recent.filter((row) => row.id === event.id || matches(rule.conditions, rule.match, row.data)).length;
    if (repeated < rule.minCount) return;
  }

  // La fila queda tomada hasta el final de la transacción: dos procesos no
  // pueden decidir a la vez si ya pasó la espera entre avisos.
  const subjectKey = rule.minCount > 1 ? "*" : `${event.subjectType ?? ""}:${event.subjectId ?? ""}`.slice(0, 255);
  const [state] = await tx.insert(schema.alertRuleState).values({ ruleId: rule.id, subjectKey, organizationId, updatedAt: now })
    .onConflictDoUpdate({ target: [schema.alertRuleState.ruleId, schema.alertRuleState.subjectKey], set: { updatedAt: now } })
    .returning();
  const sameState = and(eq(schema.alertRuleState.ruleId, rule.id), eq(schema.alertRuleState.subjectKey, subjectKey));
  if (state?.lastNotifiedAt && now.getTime() - state.lastNotifiedAt.getTime() < rule.cooldownMinutes * 60_000) {
    await tx.update(schema.alertRuleState).set({ suppressed: sql`${schema.alertRuleState.suppressed} + 1` }).where(sameState);
    await tx.update(schema.notification)
      .set({ occurrences: sql`${schema.notification.occurrences} + 1`, updatedAt: now })
      .where(scoped(schema.notification.organizationId, organizationId,
        eq(schema.notification.ruleId, rule.id),
        isNull(schema.notification.readAt),
        gte(schema.notification.createdAt, state.lastNotifiedAt),
        subjectKey === "*" ? undefined : and(
          sql`${schema.notification.subjectType} is not distinct from ${event.subjectType}`,
          sql`${schema.notification.subjectId} is not distinct from ${event.subjectId}`)));
    return;
  }

  const userIds = await resolveRecipients(tx, { organizationId, scope: event.scope, recipients: rule.recipients, subject, actorUserId: event.actorUserId });
  if (userIds.length === 0) return;
  const definition = eventDefinition(event.type);
  // Juntas viajan en una sola vuelta a la base.
  const [stored, today, { timezone }, devices] = await Promise.all([
    tx.select().from(schema.notificationPreference)
      .where(scoped(schema.notificationPreference.organizationId, organizationId, inArray(schema.notificationPreference.userId, userIds))),
    tx.select({ userId: schema.notification.userId, total: count() }).from(schema.notification)
      .where(scoped(schema.notification.organizationId, organizationId,
        eq(schema.notification.ruleId, rule.id),
        inArray(schema.notification.userId, userIds),
        gte(schema.notification.createdAt, new Date(now.getTime() - 86_400_000))))
      .groupBy(schema.notification.userId),
    getBusinessSettings(organizationId),
    !pushEnabled() ? [] : tx.selectDistinct({ userId: schema.pushDevice.userId }).from(schema.pushDevice)
      .where(scoped(schema.pushDevice.organizationId, organizationId, inArray(schema.pushDevice.userId, userIds), eq(schema.pushDevice.status, "activa"))),
  ]);
  const withPush = new Set(devices.map((row) => row.userId));

  let sent = 0;
  let first: string | null = null;
  for (const userId of userIds) {
    const preferences = (stored.find((row) => row.userId === userId) ?? DEFAULT_PREFERENCES) as NotificationPreferences;
    if (!wants(preferences, definition.module, rule.priority, event.type)) continue;
    if ((today.find((row) => row.userId === userId)?.total ?? 0) >= rule.maxPerDay) continue;
    const id = newId("notification");
    const [created] = await tx.insert(schema.notification).values({
      id, organizationId, scope: event.scope, userId, ruleId: rule.id,
      eventId: event.id, eventType: event.type, module: definition.module, priority: rule.priority,
      title: (rule.titleText && fillText(rule.titleText, subject).slice(0, 200)) || composeTitle(event.type, subject), body: (rule.bodyText && fillText(rule.bodyText, subject).slice(0, 500)) || bodyFor(rule, subject, repeated), href: subject.href,
      subjectType: event.subjectType, subjectId: event.subjectId, contactId: subject.contactId,
      createdAt: now, updatedAt: now,
    }).onConflictDoNothing().returning({ id: schema.notification.id });
    if (!created) continue;
    await tx.insert(schema.notificationDelivery).values({
      id: newId("notificationDelivery"), organizationId, notificationId: id, channel: "crm",
      nextAttemptAt: rule.priority === "critica" ? now : deliverAt(now, timezone, rule.schedule, preferences.schedule, preferences.timezone ?? undefined),
      createdAt: now,
    });
    const push = pushPreferenceSchema.safeParse((preferences as { push?: unknown }).push).data ?? DEFAULT_PUSH;
    if (withPush.has(userId) && rule.channels.includes("push") && wantsPush(push, event.type, rule.priority)) {
      await tx.insert(schema.notificationDelivery).values({
        id: newId("notificationDelivery"), organizationId, notificationId: id, channel: "push",
        nextAttemptAt: rule.priority === "critica" && push.urgentAnytime ? now : deliverAt(now, timezone, rule.priority === "critica" ? null : rule.schedule, preferences.schedule, preferences.timezone ?? undefined),
        createdAt: now,
      });
    }
    sent++;
    first ??= id;
  }
  // Los correos son una lista fija del negocio, no personas del equipo: sale uno
  // por aviso, colgado de la primera notificación, aunque lo reciban varios.
  if (first && rule.channels.includes("email") && await emailWanted(organizationId, rule.priority)) {
    await tx.insert(schema.notificationDelivery).values({
      id: newId("notificationDelivery"), organizationId, notificationId: first, channel: "email",
      nextAttemptAt: rule.priority === "critica" ? now : deliverAt(now, timezone, rule.schedule, null),
      createdAt: now,
    });
  }
  if (sent > 0) await tx.update(schema.alertRuleState).set({ lastNotifiedAt: now, suppressed: 0 }).where(sameState);
}

async function processEvent(tx: Tx, event: EventRow, now: Date): Promise<void> {
  let data: Data = event.data;
  if (isEventType(event.type)) {
    const [subject, rules] = await Promise.all([
      loadSubject(tx, event.organizationId, event.subjectType, event.subjectId),
      tx.select().from(schema.alertRule)
        .where(scoped(schema.alertRule.organizationId, event.organizationId,
          eq(schema.alertRule.eventType, event.type),
          eq(schema.alertRule.scope, event.scope),
          eq(schema.alertRule.active, true),
          event.ruleId ? eq(schema.alertRule.id, event.ruleId) : undefined))
        // Orden fijo: dos procesos toman sus filas en la misma secuencia y no se bloquean.
        .orderBy(asc(schema.alertRule.id)),
    ]);
    if (subject) {
      data = { ...event.data, ...eventData(event.type, subject.facts) };
      for (const rule of rules) await applyRule(tx, rule, { ...event, type: event.type }, data, subject, now);
    }
  }
  await tx.update(schema.appEvent).set({ status: "processed", processedAt: now, data, lastError: null }).where(eq(schema.appEvent.id, event.id));
}

/**
 * Convierte eventos pendientes en avisos. Cada evento es una transacción con
 * SKIP LOCKED: durante una publicación hay dos procesos y ninguno repite el
 * trabajo del otro; si uno muere a la mitad, el evento vuelve a quedar libre.
 */
export async function processEventsOnce(now = new Date(), onProcessed?: () => void): Promise<number> {
  const db = getDb();
  const organizations = await db.selectDistinct({ id: schema.appEvent.organizationId }).from(schema.appEvent)
    .where(and(eq(schema.appEvent.status, "pending"), lte(schema.appEvent.runAt, now)));
  for (const { id } of organizations) await ensureNotificationDefaults(id);

  let processed = 0;
  while (processed < BATCH) {
    let current: EventRow | undefined;
    try {
      await db.transaction(async (tx) => {
        [current] = await tx.select().from(schema.appEvent)
          .where(and(eq(schema.appEvent.status, "pending"), lte(schema.appEvent.runAt, now)))
          .orderBy(asc(schema.appEvent.runAt), asc(schema.appEvent.id))
          .limit(1).for("update", { skipLocked: true });
        if (current) await processEvent(tx, current, now);
      });
    } catch (error) {
      if (!current) throw error;
      const attempts = current.attempts + 1;
      const failure = (error instanceof Error ? error.message : String(error)).slice(0, 500);
      await db.update(schema.appEvent).set({
        attempts,
        errorHistory: [...current.errorHistory ?? [], { at: now.toISOString(), error: failure }],
        status: attempts >= MAX_ATTEMPTS ? "failed" : "pending",
        runAt: new Date(now.getTime() + backoff(attempts)),
        lastError: failure,
      }).where(and(eq(schema.appEvent.id, current.id), eq(schema.appEvent.status, "pending")));
      console.error(`[avisos] falló el evento ${current.type}:`, error instanceof Error ? error.message : error);
    }
    if (!current) break;
    processed++;
    onProcessed?.();
  }
  return processed;
}

export { backoff as eventBackoff };
