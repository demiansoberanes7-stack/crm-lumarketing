import { and, asc, eq, gte, isNull, lt, ne, sql } from "drizzle-orm";
import type { SessionContext } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { canManageTeam } from "@/lib/auth/team-roles";
import { CHANNEL_ORDER } from "@/lib/channels";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import type { PendingItem } from "@/lib/inicio-pending";
import { addDaysISO, dayIsoInTz, zonedWallClockToUtc } from "@/lib/time/slots";
import { agendaEnabled } from "@/server/agenda/flag";
import { getSettings } from "@/server/agenda/settings";
import { advisorId, mine } from "@/server/auth/advisor-scope";
import { listConversationPage } from "@/server/inbox/queries";
import { partyName } from "@/server/party";

const PER_KIND = 5;

/**
 * Lo que espera a esta persona hoy, para la entrada de Inicio. Cada consulta
 * va por negocio y, si es asesor, solo por lo suyo; los cobros exigen el mismo
 * permiso que el módulo de dinero.
 */
export async function listPending(session: SessionContext, now = new Date()): Promise<PendingItem[]> {
  const org = session.organizationId;
  const db = getDb();
  const advisor = advisorId(session);
  const { timezone } = await getSettings(org, session.userId);
  const today = dayIsoInTz(now, timezone);
  const dayEnd = zonedWallClockToUtc(addDaysISO(today, 1), "00:00", timezone) ?? new Date(now.getTime() + 86_400_000);
  // Las fechas límite son un día guardado a mediodía UTC, sin zona horaria.
  const dueBefore = new Date(`${addDaysISO(today, 1)}T00:00:00.000Z`);
  const overdueBefore = new Date(`${today}T00:00:00.000Z`);

  const [chats, bookings, tasks, charges] = await Promise.all([
    listConversationPage(
      org,
      { channels: CHANNEL_ORDER.filter((channel) => channel !== "comments"), filter: "waiting" },
      { limit: PER_KIND },
      { userId: session.userId, admin: canManageTeam(session.role) }
    ),
    agendaEnabled()
      ? db
          .select({ id: schema.booking.id, title: schema.booking.title, at: schema.booking.scheduledAt, name: partyName() })
          .from(schema.booking)
          .leftJoin(schema.contact, and(eq(schema.contact.id, schema.booking.contactId), eq(schema.contact.organizationId, org)))
          .leftJoin(schema.supplier, and(eq(schema.supplier.id, schema.booking.supplierId), eq(schema.supplier.organizationId, org)))
          .where(scoped(
            schema.booking.organizationId, org,
            eq(schema.booking.kind, "session"),
            eq(schema.booking.status, "agendada"),
            eq(schema.booking.isTest, false),
            gte(schema.booking.scheduledAt, now),
            lt(schema.booking.scheduledAt, dayEnd),
            advisor ? mine.booking(advisor) : undefined
          ))
          .orderBy(asc(schema.booking.scheduledAt))
          .limit(PER_KIND)
      : [],
    db
      .select({ id: schema.projectTask.id, title: schema.projectTask.title, due: schema.projectTask.dueDate, projectId: schema.projectTask.projectId })
      .from(schema.projectTask)
      .where(scoped(
        schema.projectTask.organizationId, org,
        isNull(schema.projectTask.archivedAt),
        ne(schema.projectTask.estado, "terminado"),
        lt(schema.projectTask.dueDate, dueBefore),
        advisor ? mine.task(advisor) : undefined
      ))
      .orderBy(asc(schema.projectTask.dueDate))
      .limit(PER_KIND),
    hasPermission(session.role, "charges:access")
      ? db
          .select({ id: schema.charge.id, concept: schema.charge.concept, due: schema.charge.dueDate, name: partyName(), currency: schema.charge.currency, cents: sql<number>`${schema.charge.totalAmount} - ${schema.charge.paidAmount}`.mapWith(Number) })
          .from(schema.charge)
          .leftJoin(schema.contact, and(eq(schema.contact.id, schema.charge.contactId), eq(schema.contact.organizationId, org)))
          .leftJoin(schema.supplier, and(eq(schema.supplier.id, schema.charge.supplierId), eq(schema.supplier.organizationId, org)))
          .where(scoped(
            schema.charge.organizationId, org,
            sql`${schema.charge.status} in ('pendiente', 'parcial')`,
            lt(schema.charge.dueDate, overdueBefore)
          ))
          .orderBy(asc(schema.charge.dueDate))
          .limit(PER_KIND)
      : [],
  ]);

  return [
    ...chats.conversations.map((chat): PendingItem => ({
      kind: "chat", id: chat.id, title: chat.contact.name, detail: chat.preview ?? "", at: chat.lastMessageAt, cents: null, href: `/inbox?contact=${encodeURIComponent(chat.contact.id)}`,
    })),
    ...bookings.map((booking): PendingItem => ({
      kind: "cita", id: booking.id, title: booking.title || booking.name || "Cita", detail: booking.title ? booking.name ?? "" : "", at: booking.at.toISOString(), cents: null, href: `/bookings?q=${encodeURIComponent((booking.title || booking.name || "").slice(0, 60))}`,
    })),
    ...tasks.map((task): PendingItem => ({
      kind: "tarea", id: task.id, title: task.title, detail: "", at: task.due!.toISOString(), cents: null, href: task.projectId ? `/projects?projectId=${encodeURIComponent(task.projectId)}&taskId=${encodeURIComponent(task.id)}` : `/tareas?q=${encodeURIComponent(task.title.slice(0, 60))}`,
    })),
    ...charges.map((charge): PendingItem => ({
      kind: "cobro", id: charge.id, title: charge.name ?? charge.concept, detail: charge.name ? charge.concept : "", at: charge.due!.toISOString(), cents: charge.cents, currency: charge.currency, href: "/balance",
    })),
  ];
}
