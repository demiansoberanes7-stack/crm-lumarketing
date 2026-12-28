import { and, asc, eq, inArray, lte, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { around } from "@/lib/reminders";
import { getBusinessSettings } from "@/server/business-settings";
import { eventRow } from "@/server/notifications/events";

const LOCK_KEY = 725_186;
const BATCH = 500;
/** Más tarde que esto ya no es un aviso puntual: el CRM estuvo detenido. */
const LATE_MS = 10 * 60_000;
/** Con más atrasados que estos, la persona recibe un solo aviso con el total. */
const LATE_ONE_BY_ONE = 3;

/** `Map.groupBy` no existe en Node 20. */
function groupBy<T, K>(rows: T[], key: (row: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  for (const row of rows) groups.set(key(row), [...(groups.get(key(row)) ?? []), row]);
  return groups;
}

/**
 * Convierte los recordatorios que ya tocan en eventos del centro de
 * notificaciones. Avanzar la fecha y dejar el evento ocurren en la misma
 * transacción: ni se pierden ni salen dos veces, aunque haya dos procesos.
 */
export async function fireDueReminders(now = new Date()): Promise<number> {
  const { reminder, notification, notificationDelivery } = schema;
  return getDb().transaction(async (tx) => {
    const [lock] = (await tx.execute(sql`select pg_try_advisory_xact_lock(${LOCK_KEY}) as ok`)) as unknown as { ok: boolean }[];
    if (!lock?.ok) return 0;
    const due = await tx.select().from(reminder).where(and(eq(reminder.active, true), lte(reminder.nextAt, now)))
      .orderBy(asc(reminder.nextAt)).limit(BATCH).for("update", { skipLocked: true });

    const organizations = groupBy(due, (row) => row.organizationId);
    for (const [organizationId, rows] of organizations) {
      const { timezone } = await getBusinessSettings(organizationId);
      const fired: { id: string; userId: string | null; at: Date }[] = [];
      for (const row of rows) {
        const { last, next } = around(row, timezone, now);
        const at = last ?? row.nextAt!;
        await tx.update(reminder).set({ pendingAt: at, nextAt: next }).where(scoped(reminder.organizationId, organizationId, eq(reminder.id, row.id)));
        fired.push({ id: row.id, userId: row.assignedUserId, at });
      }

      // De noche o en silencio los avisos esperan: el más nuevo sustituye al que no ha salido.
      await tx.update(notificationDelivery).set({ status: "CANCELLED", lastError: "Lo sustituyó un aviso más reciente del mismo recordatorio" })
        .where(scoped(notificationDelivery.organizationId, organizationId,
          inArray(notificationDelivery.status, ["PENDING", "RETRYING"]),
          inArray(notificationDelivery.notificationId, tx.select({ id: notification.id }).from(notification)
            .where(scoped(notification.organizationId, organizationId, eq(notification.subjectType, "reminder"), inArray(notification.subjectId, fired.map((row) => row.id)))))));

      const events: (typeof schema.appEvent.$inferInsert)[] = [];
      const add = (type: string, id: string, at: Date) => events.push(eventRow({
        organizationId, type: "reminder.due", subject: { type, id }, actorUserId: null, dedupeKey: `${type}:${id}:${at.toISOString()}`,
      }, now));
      for (const [userId, own] of groupBy(fired, (row) => row.userId)) {
        const late = own.filter((row) => now.getTime() - row.at.getTime() > LATE_MS);
        const together = userId !== null && late.length > LATE_ONE_BY_ONE;
        if (together) add("reminders_late", userId, now);
        for (const row of own) if (!together || !late.includes(row)) add("reminder", row.id, row.at);
      }
      await tx.insert(schema.appEvent).values(events).onConflictDoNothing();
    }
    return due.length;
  });
}
