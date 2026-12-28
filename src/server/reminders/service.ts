import { and, asc, eq, gte, isNotNull, or, type SQL } from "drizzle-orm";
import type { SessionContext } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { ALARM } from "@/lib/reminder-alarm";
import { around, reminderState, waitingSince, type ReminderDto, type ReminderInput, type ReminderPlan } from "@/lib/reminders";
import { advisorId } from "@/server/auth/advisor-scope";
import { getBusinessSettings } from "@/server/business-settings";
import { eventRow } from "@/server/notifications/events";
import { attendNotices, hush } from "./alarm";

const r = schema.reminder;
const LIST_LIMIT = 500;
/** Lo ya hecho se queda a la vista un mes. */
const DONE_DAYS = 30;

export class ReminderError extends Error {
  constructor(readonly status: 404 | 422, message: string) { super(message); }
}
const missing = () => new ReminderError(404, "Ese recordatorio ya no existe.");

/** Los que son para esta persona o los creó ella. */
const own = (userId: string) => or(eq(r.assignedUserId, userId), eq(r.createdBy, userId))!;

/** Un asesor solo alcanza los suyos; administración, todos. */
function reachable(session: SessionContext, id: string): SQL {
  const advisor = advisorId(session);
  return scoped(r.organizationId, session.organizationId, eq(r.id, id), advisor ? own(advisor) : undefined);
}

export async function listReminders(session: SessionContext, team: boolean, now = new Date()): Promise<{ reminders: ReminderDto[]; timezone: string }> {
  const { timezone } = await getBusinessSettings(session.organizationId);
  const rows = await getDb().select({ row: r, assignedName: schema.user.name }).from(r)
    .leftJoin(schema.user, eq(schema.user.id, r.assignedUserId))
    .where(scoped(r.organizationId, session.organizationId,
      team && !advisorId(session) ? undefined : own(session.userId),
      or(eq(r.active, false), isNotNull(r.nextAt), isNotNull(r.pendingAt), gte(r.lastDoneAt, new Date(now.getTime() - DONE_DAYS * 86_400_000)))))
    .orderBy(asc(r.nextAt), asc(r.id)).limit(LIST_LIMIT);
  return {
    timezone,
    reminders: rows.map(({ row, assignedName }) => ({
      id: row.id, title: row.title, notes: row.notes, assignedUserId: row.assignedUserId, assignedName, active: row.active,
      repeat: row.repeat, every: row.every, startsOn: row.startsOn, atTime: row.atTime, untilTime: row.untilTime,
      ...reminderState(row, timezone, now),
    })).sort((a, b) => (a.at ?? "9").localeCompare(b.at ?? "9")),
  };
}

/** Un asesor solo se recuerda a sí mismo; administración elige a alguien del equipo. */
async function assignee(session: SessionContext, wanted: string | null | undefined, current: string | null): Promise<string | null> {
  if (!wanted || wanted === current) return current;
  if (wanted === session.userId) return wanted;
  if (advisorId(session)) throw new ReminderError(422, "Solo administración puede crear recordatorios para otra persona.");
  const [member] = await getDb().select({ id: schema.member.id }).from(schema.member)
    .where(and(eq(schema.member.organizationId, session.organizationId), eq(schema.member.userId, wanted))).limit(1);
  if (!member) throw new ReminderError(422, "Esa persona ya no está en el equipo.");
  return wanted;
}

async function firstNotice(organizationId: string, plan: ReminderPlan, now: Date): Promise<Date> {
  const { next } = around(plan, (await getBusinessSettings(organizationId)).timezone, now);
  if (!next) throw new ReminderError(422, "Esa fecha y hora ya pasaron. Elige una que falte por llegar.");
  return next;
}

export async function createReminder(session: SessionContext, input: ReminderInput, now = new Date()): Promise<string> {
  const id = newId("reminder");
  const [assignedUserId, nextAt] = await Promise.all([assignee(session, input.assignedUserId, session.userId), firstNotice(session.organizationId, input, now)]);
  await getDb().insert(r).values({ ...input, id, organizationId: session.organizationId, createdBy: session.userId, assignedUserId, nextAt });
  return id;
}

const PLAN = ["repeat", "every", "startsOn", "atTime", "untilTime"] as const;

export async function updateReminder(session: SessionContext, id: string, input: ReminderInput, now = new Date()): Promise<void> {
  const [current] = await getDb().select().from(r).where(reachable(session, id)).limit(1);
  if (!current) throw missing();
  const assignedUserId = await assignee(session, input.assignedUserId, current.assignedUserId);
  // Corregir el texto no mueve la fecha ni da por atendido lo que espera.
  const moved = PLAN.some((key) => input[key] !== current[key]);
  const nextAt = moved ? await firstNotice(session.organizationId, input, now) : null;
  const rows = await getDb().update(r)
    .set({ ...input, assignedUserId, updatedAt: now, ...(moved ? { nextAt, pendingAt: null, active: true } : {}) })
    .where(reachable(session, id)).returning({ id: r.id });
  if (rows.length === 0) throw missing();
}

export async function deleteReminder(session: SessionContext, id: string): Promise<void> {
  const rows = await getDb().delete(r).where(reachable(session, id)).returning({ id: r.id });
  if (rows.length === 0) throw missing();
}

/**
 * Marca como hecha la vez que la persona tenía a la vista (`at`). Un doble toque,
 * o una pantalla vieja, no se lleva la siguiente: responde `false` y no cambia nada.
 */
export async function completeReminder(session: SessionContext, id: string, at: Date, now = new Date()): Promise<boolean> {
  const { timezone } = await getBusinessSettings(session.organizationId);
  const people = await getDb().transaction(async (tx) => {
    const [row] = await tx.select().from(r).where(reachable(session, id)).limit(1).for("update");
    if (!row) throw missing();
    const waiting = waitingSince(row, now);
    const current = waiting ?? row.nextAt;
    if (!row.active || current?.getTime() !== at.getTime()) return null;
    // Si se adelantó, se salta esa vez y sigue la que viene.
    const { next } = around(row, timezone, waiting ? now : current);
    await tx.update(r).set({ pendingAt: null, nextAt: next, lastDoneAt: now, updatedAt: now }).where(reachable(session, id));
    return attendNotices(tx, session.organizationId, id, now);
  });
  if (people) hush(session.organizationId, people);
  return people !== null;
}

/** Calla la alarma y la vuelve a sonar en unos minutos. La fecha del recordatorio no cambia. */
export async function snoozeReminder(session: SessionContext, id: string, at: Date, now = new Date()): Promise<boolean> {
  const people = await getDb().transaction(async (tx) => {
    const [row] = await tx.select().from(r).where(reachable(session, id)).limit(1).for("update");
    if (!row) throw missing();
    if (!row.active || row.pendingAt?.getTime() !== at.getTime()) return null;
    const attended = await attendNotices(tx, session.organizationId, id, now);
    const again = new Date(now.getTime() + ALARM.snoozeMinutes * 60_000);
    // Al llegar la hora, el aviso solo sale si sigue sin atenderse. La clave por minuto absorbe el doble toque.
    await tx.insert(schema.appEvent).values({
      ...eventRow({ organizationId: session.organizationId, type: "reminder.due", subject: { type: "reminder", id }, actorUserId: null, dedupeKey: `reminder:${id}:pospuesto:${again.toISOString().slice(0, 16)}` }, now),
      runAt: again,
    }).onConflictDoNothing();
    return attended;
  });
  if (people) hush(session.organizationId, people);
  return people !== null;
}

export async function setReminderActive(session: SessionContext, id: string, active: boolean, now = new Date()): Promise<void> {
  const [row] = await getDb().select().from(r).where(reachable(session, id)).limit(1);
  if (!row) throw missing();
  if (row.active === active) return;
  if (row.repeat === "once") throw new ReminderError(422, "Solo se pausa lo que se repite.");
  const nextAt = active ? await firstNotice(session.organizationId, row, now) : null;
  await getDb().update(r).set({ active, nextAt, pendingAt: null, updatedAt: now }).where(reachable(session, id));
}

/** Cambió la zona horaria del negocio: los próximos avisos se recalculan. */
export async function rescheduleReminders(organizationId: string, timeZone: string, now = new Date()): Promise<void> {
  const rows = await getDb().select().from(r).where(scoped(r.organizationId, organizationId, eq(r.active, true), isNotNull(r.nextAt)));
  for (const row of rows) {
    const { last, next } = around(row, timeZone, now);
    // Uno de una sola vez que con la zona nueva ya pasó, avisa en la siguiente vuelta.
    await getDb().update(r).set({ nextAt: next ?? last }).where(scoped(r.organizationId, organizationId, eq(r.id, row.id), eq(r.nextAt, row.nextAt!)));
  }
}
