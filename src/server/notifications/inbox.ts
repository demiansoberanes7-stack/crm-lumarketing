import { and, count, desc, eq, ilike, inArray, isNotNull, isNull, lt, ne, or, sql, type SQL } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { canManageTeam } from "@/lib/auth/team-roles";
import { DEFAULT_PREFERENCES, type NotificationPreferences, type Priority } from "@/lib/notifications/catalog";
import type { PushPreferences } from "@/lib/notifications/push";
import type { SessionContext } from "@/lib/auth/session";
import { isInstanceOwner } from "@/server/auth/on-signup";
import { publish } from "@/server/events/bus";

const n = schema.notification;
type Person = Pick<SessionContext, "organizationId" | "userId" | "role">;

/**
 * Avisos de esta persona en este negocio. Los de plataforma se suman desde
 * cualquier negocio, pero solo mientras siga siendo dueña de la instancia.
 */
async function ownNotifications(person: Person, dismissed = false): Promise<SQL> {
  const company = and(eq(n.organizationId, person.organizationId), eq(n.scope, "empresa"));
  const visible = (await isInstanceOwner(person.userId)) ? or(company, eq(n.scope, "plataforma")) : company;
  return and(
    eq(n.userId, person.userId),
    isNotNull(n.deliveredAt),
    dismissed ? isNotNull(n.dismissedAt) : isNull(n.dismissedAt),
    visible,
    // Un contacto reasignado deja de ser suyo: tampoco debe seguir viendo su nombre aquí.
    canManageTeam(person.role) ? undefined : sql`(${n.contactId} is null or ${n.subjectType} not in ('contact', 'conversation') or exists (
      select 1 from contact own_contact where own_contact.id = ${n.contactId} and own_contact.organization_id = ${n.organizationId} and own_contact.assigned_user_id = ${person.userId}))`
  )!;
}

export type NotificationFilters = { unread?: boolean; module?: string; priority?: Priority; q?: string; before?: Date; limit: number };

export async function listNotifications(person: Person, filters: NotificationFilters) {
  const own = await ownNotifications(person);
  const rows = await getDb().select({
    id: n.id, title: n.title, body: n.body, href: n.href, module: n.module, priority: n.priority,
    occurrences: n.occurrences, readAt: n.readAt, deliveredAt: n.deliveredAt, scope: n.scope,
  }).from(n).where(and(
    own,
    filters.unread ? isNull(n.readAt) : undefined,
    filters.module ? eq(n.module, filters.module) : undefined,
    filters.priority ? eq(n.priority, filters.priority) : undefined,
    filters.q ? ilike(n.title, `%${filters.q.replace(/[\\%_]/g, "\\$&")}%`) : undefined,
    filters.before ? lt(n.deliveredAt, filters.before) : undefined
  )).orderBy(desc(n.deliveredAt), desc(n.id)).limit(filters.limit + 1);
  const admin = canManageTeam(person.role);
  return {
    notifications: rows.slice(0, filters.limit).map((row) => ({
      ...row,
      // Un asesor no entra a Ajustes: sin enlace es mejor que una pantalla negada.
      href: !admin && row.href?.startsWith("/settings") ? null : row.href,
    })),
    hasMore: rows.length > filters.limit,
  };
}

/** Lo informativo se lee cuando se quiere: no enciende el contador. */
export async function unreadCount(person: Person): Promise<number> {
  const [row] = await getDb().select({ total: count() }).from(n)
    .where(and(await ownNotifications(person), isNull(n.readAt), ne(n.priority, "informativa")));
  return row?.total ?? 0;
}

export async function markRead(person: Person, input: { ids?: string[]; all?: boolean; read: boolean }): Promise<number> {
  const rows = await getDb().update(n).set({ readAt: input.read ? new Date() : null })
    .where(and(
      await ownNotifications(person),
      input.read ? isNull(n.readAt) : isNotNull(n.readAt),
      input.all ? undefined : inArray(n.id, input.ids ?? [])
    )).returning({ id: n.id });
  // Las demás pestañas de esta persona actualizan su contador.
  if (rows.length > 0) publish(person.organizationId, { type: "notification.new", data: { userId: person.userId } });
  return rows.length;
}

/** Borrarlo también lo da por leído: un aviso que ya no se ve no debe seguir contando. */
export async function setDismissed(person: Person, ids: string[], dismissed: boolean): Promise<number> {
  const now = new Date();
  const rows = await getDb().update(n).set(dismissed ? { dismissedAt: now, readAt: sql`coalesce(${n.readAt}, ${now.toISOString()}::timestamp)` } : { dismissedAt: null })
    .where(and(await ownNotifications(person, !dismissed), inArray(n.id, ids))).returning({ id: n.id });
  if (rows.length > 0) publish(person.organizationId, { type: "notification.new", data: { userId: person.userId } });
  return rows.length;
}

const p = schema.notificationPreference;
export async function getPreferences(person: Person): Promise<NotificationPreferences> {
  const [row] = await getDb().select().from(p).where(scoped(p.organizationId, person.organizationId, eq(p.userId, person.userId))).limit(1);
  return row ? { minPriority: row.minPriority, mutedModules: row.mutedModules as NotificationPreferences["mutedModules"], schedule: row.schedule, mutedEvents: row.mutedEvents, timezone: row.timezone } : DEFAULT_PREFERENCES;
}

export async function savePreferences(person: Person, preferences: NotificationPreferences & { push?: PushPreferences }): Promise<void> {
  const set = { ...preferences, updatedAt: new Date() };
  await getDb().insert(p).values({ id: newId("notificationPreference"), organizationId: person.organizationId, userId: person.userId, ...set })
    .onConflictDoUpdate({ target: [p.organizationId, p.userId], set });
}
