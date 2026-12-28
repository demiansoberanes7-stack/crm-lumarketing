import { and, desc, eq, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import type { SessionContext } from "@/lib/auth/session";
import { canManageTeam } from "@/lib/auth/team-roles";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { FOLLOW_UP_AFTER_MINUTES, type FollowUp, type FollowUpInput, type FollowUpKind, type FollowUpList, type FollowUpResult } from "@/lib/outcomes";
import { hhmm } from "@/lib/agenda/view-model";
import { dayIsoInTz, minutesInTz, zonedWallClockToUtc } from "@/lib/time/slots";
import { agendaEnabled } from "@/server/agenda/flag";
import { markBookingStatus, rescheduleBooking } from "@/server/agenda/service";
import { getSettings } from "@/server/agenda/settings";
import { canAccess } from "@/server/auth/advisor-scope";
import { getBusinessSettings } from "@/server/business-settings";
import { partyName } from "@/server/party";
import { updateTask } from "@/server/projects/tasks";
import { taskHasTime, taskMoment } from "./moment";

const LIMIT = 50;
const b = schema.booking;
const t = schema.projectTask;

export class FollowUpError extends Error {
  constructor(readonly status: 404 | 409 | 422, message: string) { super(message); }
}

type Row = FollowUp & { startsAt: Date | null; endsAt: Date | null; dueDate: Date | null; projectId: string | null };

const cutoff = (now: Date) => sql`${new Date(now.getTime() - FOLLOW_UP_AFTER_MINUTES * 60_000).toISOString()}::timestamp`;

/** Lo suyo; administración responde además por lo que no tiene a nadie del equipo a cargo. */
function answersFor(session: SessionContext, responsible: SQL): SQL {
  const own = sql`${responsible} = ${session.userId}`;
  if (!canManageTeam(session.role)) return own;
  return or(own, sql`not exists (select 1 from member m where m.organization_id = ${session.organizationId} and m.user_id = ${responsible})`)!;
}

const dateLabel = (at: Date, timeZone: string, time: boolean) => new Intl.DateTimeFormat("es-MX", {
  timeZone, weekday: "long", day: "numeric", month: "long", ...(time ? { hour: "numeric", minute: "2-digit" } : {}),
}).format(at);

const bookingPending = (now: Date) => and(eq(b.kind, "session"), eq(b.status, "agendada"), eq(b.isTest, false), sql`${b.scheduledAt} <= ${cutoff(now)}`);
const taskPending = (timezone: string, now: Date) => and(
  isNull(t.archivedAt), ne(t.estado, "terminado"),
  sql`not exists (select 1 from project p where p.id = ${t.projectId} and p.archived_at is not null)`,
  sql`${taskMoment(timezone)} <= ${cutoff(now)}`,
);

async function bookings(organizationId: string, where: SQL | undefined, zone: string, now: Date): Promise<{ rows: Row[]; total: number }> {
  if (!agendaEnabled()) return { rows: [], total: 0 };
  const rows = await getDb()
    .select({ id: b.id, title: b.title, at: b.scheduledAt, name: partyName(), total: sql<number>`count(*) over ()::int` })
    .from(b)
    .leftJoin(schema.contact, and(eq(schema.contact.id, b.contactId), eq(schema.contact.organizationId, organizationId)))
    .leftJoin(schema.supplier, and(eq(schema.supplier.id, b.supplierId), eq(schema.supplier.organizationId, organizationId)))
    .where(scoped(b.organizationId, organizationId, bookingPending(now), where))
    .orderBy(desc(b.scheduledAt)).limit(LIMIT);
  return {
    total: rows[0]?.total ?? 0,
    rows: rows.map((row) => ({
      kind: "cita", id: row.id, title: row.title || row.name || "Cita", detail: row.title ? row.name : null, at: row.at.toISOString(),
      when: dateLabel(row.at, zone, true), time: hhmm(minutesInTz(row.at, zone)), startsAt: row.at, endsAt: null, dueDate: null, projectId: null,
    })),
  };
}

async function tasks(organizationId: string, where: SQL | undefined, zone: string, now: Date): Promise<{ rows: Row[]; total: number }> {
  // El día de una tarea acaba a la hora del negocio, igual que en sus avisos.
  const { timezone } = await getBusinessSettings(organizationId);
  const rows = await getDb()
    .select({
      id: t.id, title: t.title, startsAt: t.startAt, endsAt: t.endAt, dueDate: t.dueDate, projectId: t.projectId, project: schema.project.name, name: partyName(),
      at: sql<string>`to_char(${taskMoment(timezone)}, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`, timed: taskHasTime(timezone), total: sql<number>`count(*) over ()::int`,
    })
    .from(t)
    .leftJoin(schema.project, and(eq(schema.project.id, t.projectId), eq(schema.project.organizationId, organizationId)))
    .leftJoin(schema.contact, and(eq(schema.contact.id, t.contactId), eq(schema.contact.organizationId, organizationId)))
    .leftJoin(schema.supplier, and(eq(schema.supplier.id, t.supplierId), eq(schema.supplier.organizationId, organizationId)))
    .where(scoped(t.organizationId, organizationId, taskPending(timezone, now), where))
    .orderBy(desc(taskMoment(timezone))).limit(LIMIT);
  return {
    total: rows[0]?.total ?? 0,
    rows: rows.map(({ timed, project, name, total: _total, ...row }) => {
      const starts = row.startsAt ?? row.endsAt;
      return {
        ...row, kind: "tarea", detail: project ?? name,
        // La fecha límite es un día guardado a mediodía UTC.
        when: timed ? dateLabel(starts!, zone, true) : dateLabel(new Date(`${row.dueDate!.toISOString().slice(0, 10)}T12:00:00Z`), "UTC", false),
        time: timed ? hhmm(minutesInTz(starts!, zone)) : null,
      };
    }),
  };
}

/** Citas y tareas vencidas sin resultado que le toca responder a esta persona, la más reciente primero. */
export async function listFollowUps(session: SessionContext, now = new Date()): Promise<FollowUpList> {
  const org = session.organizationId;
  const { timezone } = await getSettings(org, session.userId);
  const [citas, tareas] = await Promise.all([
    bookings(org, answersFor(session, sql`coalesce(${b.userId}, ${schema.contact.assignedUserId})`), timezone, now),
    tasks(org, answersFor(session, sql`coalesce(${t.assigneeId}, ${schema.project.assignedUserId})`), timezone, now),
  ]);
  return {
    total: citas.total + tareas.total,
    today: dayIsoInTz(now, timezone),
    items: [...citas.rows, ...tareas.rows].sort((x, y) => y.at.localeCompare(x.at)).slice(0, LIMIT)
      .map(({ kind, id, title, detail, at, when, time }) => ({ kind, id, title, detail, at, when, time })),
  };
}

async function pendingOne(organizationId: string, kind: FollowUpKind, id: string, zone: string, now: Date): Promise<Row | undefined> {
  const { rows } = kind === "cita"
    ? await bookings(organizationId, eq(b.id, id), zone, now)
    : await tasks(organizationId, eq(t.id, id), zone, now);
  return rows[0];
}

/** ¿Sigue esperando resultado? Lo pregunta el aviso antes de salir; el plazo ya lo puso su regla. */
export async function needsFollowUp(organizationId: string, kind: FollowUpKind, id: string, now = new Date()): Promise<boolean> {
  return Boolean(await pendingOne(organizationId, kind, id, "UTC", new Date(now.getTime() + FOLLOW_UP_AFTER_MINUTES * 60_000)));
}

const BOOKING_STATUS: Record<FollowUpResult, "realizada" | "concluida" | "no_show"> = { hecha: "realizada", concluida: "concluida", no_realizada: "no_show" };

export async function answerFollowUp(session: SessionContext, kind: FollowUpKind, id: string, input: FollowUpInput, now = new Date()): Promise<void> {
  const organizationId = session.organizationId;
  const table = kind === "cita" ? b : t;
  const [exists] = await getDb().select({ id: table.id }).from(table as typeof b).where(scoped(table.organizationId, organizationId, eq(table.id, id))).limit(1);
  if (!exists || !(await canAccess(session, kind === "cita" ? "booking" : "task", id))) {
    throw new FollowUpError(404, kind === "cita" ? "Esa cita ya no existe." : "Esa tarea ya no existe.");
  }
  const { timezone } = await getSettings(organizationId, session.userId);
  const item = await pendingOne(organizationId, kind, id, timezone, now);
  if (!item || Date.parse(item.at) !== Date.parse(input.at)) throw new FollowUpError(409, "Alguien ya la actualizó.");

  if (input.result !== "reagendada") {
    if (kind === "cita") return markBookingStatus({ organizationId, bookingId: id, status: BOOKING_STATUS[input.result] });
    await updateTask(organizationId, item.projectId, id, { archived: true, ...(input.result === "hecha" ? { estado: "terminado" as const } : {}) },
      input.result === "hecha" ? undefined : input.result);
    return;
  }

  if (item.time === null) {
    if (input.day < dayIsoInTz(now, timezone)) throw new FollowUpError(422, "Elige hoy o una fecha posterior.");
    // Un horario de un día anterior al nuevo límite ya no dice nada.
    await updateTask(organizationId, item.projectId, id, { dueDate: `${input.day}T12:00:00.000Z`, startAt: null, endAt: null });
    return;
  }
  const start = input.time ? zonedWallClockToUtc(input.day, input.time, timezone) : null;
  if (!start) throw new FollowUpError(422, "Elige la fecha y la hora.");
  if (start <= now) throw new FollowUpError(422, "Esa hora ya pasó. Elige una que falte por llegar.");
  if (kind === "cita") {
    await rescheduleBooking({ organizationId, bookingId: id, startUtc: start.toISOString(), now });
    return;
  }
  const end = new Date(start.getTime() + (item.endsAt!.getTime() - item.startsAt!.getTime()));
  await updateTask(organizationId, item.projectId, id, {
    startAt: start.toISOString(), endAt: end.toISOString(),
    ...(item.dueDate ? { dueDate: `${dayIsoInTz(end, timezone)}T12:00:00.000Z` } : {}),
  });
}

export type FollowUpCounts = { hechas: number; concluidas: number; noRealizadas: number; reagendadas: number; sinActualizar: number };

/** En qué terminó lo que tocaba en el período; lo reagendado cuenta el día en que se movió. */
export async function followUpMetrics(organizationId: string, from: Date, now: Date, userId?: string): Promise<{ citas: FollowUpCounts; tareas: FollowUpCounts }> {
  const { timezone } = await getBusinessSettings(organizationId);
  const [start, end] = [sql`${from.toISOString()}::timestamp`, sql`${now.toISOString()}::timestamp`];
  const count = (where: SQL) => sql<number>`count(*) filter (where ${where})::int`;
  const inPeriod = (moment: SQL) => sql`${moment} >= ${start} and ${moment} <= ${end}`;
  const at = sql`${b.scheduledAt}`;
  const due = taskMoment(timezone);
  const [[citas], [tareas]] = await Promise.all([
    getDb().select({
      hechas: count(sql`${b.status} = 'realizada' and ${inPeriod(at)}`),
      concluidas: count(sql`${b.status} = 'concluida' and ${inPeriod(at)}`),
      noRealizadas: count(sql`${b.status} = 'no_show' and ${inPeriod(at)}`),
      reagendadas: count(inPeriod(sql`${b.rescheduledAt}`)),
      sinActualizar: count(sql`${b.status} = 'agendada' and ${at} >= ${start} and ${at} <= ${cutoff(now)}`),
    }).from(b).where(scoped(b.organizationId, organizationId, eq(b.kind, "session"), eq(b.isTest, false), userId ? eq(b.userId, userId) : undefined)),
    getDb().select({
      hechas: count(sql`${t.estado} = 'terminado' and ${inPeriod(due)}`),
      concluidas: count(sql`${t.outcome} = 'concluida' and ${inPeriod(due)}`),
      noRealizadas: count(sql`${t.outcome} = 'no_realizada' and ${inPeriod(due)}`),
      reagendadas: count(inPeriod(sql`${t.rescheduledAt}`)),
      sinActualizar: count(sql`${t.archivedAt} is null and ${t.estado} <> 'terminado' and ${due} >= ${start} and ${due} <= ${cutoff(now)}`),
    }).from(t).where(scoped(t.organizationId, organizationId, userId ? eq(t.assigneeId, userId) : undefined)),
  ]);
  return { citas: citas!, tareas: tareas! };
}
