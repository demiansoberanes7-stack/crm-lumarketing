import { and, asc, eq, gte, inArray, isNotNull, isNull, lt, lte, sql } from "drizzle-orm";
import type { SessionContext } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { ALARM, type RingingReminder } from "@/lib/reminder-alarm";
import { publish } from "@/server/events/bus";

const { reminder: r, notification: n, notificationDelivery: v, pushDevice: d } = schema;
const MINUTE = 60_000;
type Db = Pick<ReturnType<typeof getDb>, "update">;

/** El aviso de la vez que sigue sin atenderse. Leerlo o borrarlo cuenta como haberse enterado. */
const unattended = and(
  eq(n.organizationId, r.organizationId), eq(n.subjectType, "reminder"), eq(n.subjectId, r.id), eq(n.userId, r.assignedUserId),
  isNull(n.readAt), isNull(n.dismissedAt), gte(n.createdAt, r.pendingAt),
);
const waiting = and(eq(r.active, true), isNotNull(r.pendingAt));

/** Los que deben sonar ahora en la pantalla de esta persona. */
export async function ringingReminders(session: SessionContext, now = new Date()): Promise<RingingReminder[]> {
  const rows = await getDb().select({ id: r.id, notificationId: n.id, title: r.title, notes: r.notes, at: r.pendingAt }).from(r)
    .innerJoin(n, unattended)
    .where(scoped(r.organizationId, session.organizationId, eq(r.assignedUserId, session.userId), waiting,
      // La campana lo entrega: en horario de silencio todavía no suena.
      gte(n.deliveredAt, new Date(now.getTime() - ALARM.freshMinutes * MINUTE))))
    .orderBy(asc(r.pendingAt), asc(n.createdAt));
  // Tras posponer puede haber dos avisos de la misma vez: manda el último.
  return [...new Map(rows.map((row) => [row.id, { ...row, at: row.at!.toISOString() }])).values()];
}

/**
 * Vuelve a mandar al celular lo que nadie ha atendido. Es el mismo aviso otra
 * vez, no uno nuevo: la campana no se llena. `status = SENT` en la propia
 * actualización evita que dos procesos lo repitan.
 */
export async function ringAgain(now = new Date()): Promise<number> {
  return getDb().transaction(async (tx) => {
    const due = await tx.select({ id: v.id }).from(r).innerJoin(n, unattended).innerJoin(v, and(eq(v.notificationId, n.id), eq(v.channel, "push")))
      .where(and(waiting, eq(v.status, "SENT"), lt(n.occurrences, ALARM.times),
        lte(v.sentAt, new Date(now.getTime() - ALARM.everyMinutes * MINUTE)),
        // Si el servidor estuvo detenido, no retoma alarmas viejas.
        gte(v.sentAt, new Date(now.getTime() - 3 * ALARM.everyMinutes * MINUTE))));
    if (due.length === 0) return 0;
    const again = await tx.update(v).set({ status: "PENDING", nextAttemptAt: now, attempts: 0 })
      .where(and(inArray(v.id, due.map((row) => row.id)), eq(v.status, "SENT"))).returning({ id: v.notificationId });
    if (again.length === 0) return 0;
    const ids = again.map((row) => row.id);
    await tx.update(n).set({ occurrences: sql`${n.occurrences} + 1`, updatedAt: now }).where(inArray(n.id, ids));
    // Cada aparato recuerda el último que recibió para no repetirlo; aquí sí se repite.
    await tx.update(d).set({ lastNotificationId: null }).where(inArray(d.lastNotificationId, ids));
    return again.length;
  });
}

/** La persona ya respondió: sus avisos quedan leídos. Devuelve a quién avisarle. */
export async function attendNotices(db: Db, organizationId: string, reminderId: string, now: Date): Promise<string[]> {
  const rows = await db.update(n).set({ readAt: now })
    .where(scoped(n.organizationId, organizationId, eq(n.subjectType, "reminder"), eq(n.subjectId, reminderId), isNull(n.readAt)))
    .returning({ userId: n.userId });
  return [...new Set(rows.map((row) => row.userId))];
}

/** Las demás pantallas de esas personas se callan. */
export function hush(organizationId: string, userIds: string[]): void {
  for (const userId of userIds) publish(organizationId, { type: "notification.new", data: { userId } });
}
