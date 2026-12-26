import { and, eq, sql, type SQL } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import type { EventType } from "@/lib/notifications/catalog";
import { getBusinessSettings } from "@/server/business-settings";
import { ensureNotificationDefaults } from "./defaults";
import { eventRow } from "./events";

/** Al encender el módulo solo se avisa de lo reciente, no de años de atrasos. */
const LOOKBACK_MS = 3 * 86_400_000;
const LIMIT = 200;
const LOCK_KEY = 725_025;

type Found = { id: string; anchor: string; data: Record<string, unknown> };
type Range = { organizationId: string; from: string; to: string; timezone: string };
const at = (value: string) => sql`${value}::timestamp`;
/** Fin del día de vencimiento, en la hora del negocio. */
const endOfDay = (column: SQL, timezone: string) => sql`(((${column}::date + 1)::timestamp at time zone ${timezone}) at time zone 'UTC')`;

/**
 * Cada consulta devuelve el momento exacto en que empezó la espera (`anchor`).
 * Con él se arma la clave que impide avisar dos veces de lo mismo, y por eso
 * un mensaje nuevo del cliente tras la respuesta sí vuelve a contar.
 */
const SCANS: Partial<Record<EventType, { subject: string; ahead?: true; fromNow?: true; query: (range: Range) => SQL }>> = {
  "conversation.message": {
    subject: "conversation", fromNow: true,
    query: ({ organizationId, from, to }) => sql`
      select c.id, c.last_inbound_at::text as anchor, jsonb_build_object('channel', c.channel) as data
      from conversation c join contact k on k.id = c.contact_id and k.archived_at is null
      where c.organization_id = ${organizationId} and c.is_test = false and c.unread_count > 0 and c.last_inbound_at between ${at(from)} and ${at(to)}
        and not exists (select 1 from message o where o.organization_id = c.organization_id and o.conversation_id = c.id and o.direction = 'out' and o.status <> 'failed' and o.created_at > c.last_inbound_at)
      order by c.last_inbound_at limit ${LIMIT}`,
  },
  "lead.stale": {
    subject: "contact", fromNow: true,
    query: ({ organizationId, from, to }) => sql`
      select l.contact_id as id, l.last_activity_at::text as anchor, '{}'::jsonb as data
      from lead l join pipeline_stage s on s.id = l.stage_id and s.kind = 'open' join contact k on k.id = l.contact_id and k.archived_at is null and k.is_draft = false
      where l.organization_id = ${organizationId} and l.archived_at is null and l.is_primary = true and l.last_activity_at between ${at(from)} and ${at(to)}
      order by l.last_activity_at limit ${LIMIT}`,
  },
  "quote.expired": {
    subject: "quote", fromNow: true,
    query: ({ organizationId, from, to }) => sql`
      select q.id, q.valid_until::text as anchor, '{}'::jsonb as data from quote q
      where q.organization_id = ${organizationId} and q.status in ('sent', 'viewed') and q.archived_at is null and q.valid_until between ${at(from)} and ${at(to)}
      order by q.valid_until limit ${LIMIT}`,
  },
  "project.late": {
    subject: "project", fromNow: true,
    query: ({ organizationId, from, to, timezone }) => sql`
      select p.id, ${endOfDay(sql`p.end_date`, timezone)}::text as anchor, '{}'::jsonb as data from project p
      where p.organization_id = ${organizationId} and p.archived_at is null and p.estado = 'activo' and p.status not in ('terminado', 'completado', 'cancelado') and p.end_date is not null
        and ${endOfDay(sql`p.end_date`, timezone)} between ${at(from)} and ${at(to)}
      order by p.end_date limit ${LIMIT}`,
  },
  "campaign.finished": {
    subject: "campaign", fromNow: true,
    query: ({ organizationId, from, to }) => sql`
      select b.id, b.completed_at::text as anchor, '{}'::jsonb as data from broadcast_campaign b
      where b.organization_id = ${organizationId} and b.completed_at between ${at(from)} and ${at(to)} limit ${LIMIT}`,
  },
  "campaign.failed": {
    subject: "campaign", fromNow: true,
    query: ({ organizationId, from, to }) => sql`
      select b.id, b.completed_at::text as anchor, jsonb_build_object('failed', count(*)) as data
      from broadcast_campaign b join broadcast_recipient r on r.campaign_id = b.id and r.status = 'failed'
      where b.organization_id = ${organizationId} and b.completed_at between ${at(from)} and ${at(to)} group by b.id limit ${LIMIT}`,
  },
  "team.joined": {
    subject: "member", fromNow: true,
    query: ({ organizationId, from, to }) => sql`
      select m.id, m.created_at::text as anchor, '{}'::jsonb as data from member m
      where m.organization_id = ${organizationId} and m.role <> 'owner' and m.created_at between ${at(from)} and ${at(to)} limit ${LIMIT}`,
  },
  "booking.soon": {
    subject: "booking", ahead: true,
    query: ({ organizationId, from, to }) => sql`
      select b.id, b.scheduled_at::text as anchor, '{}'::jsonb as data from booking b
      where b.organization_id = ${organizationId} and b.is_test = false and b.kind <> 'block' and b.status = 'agendada' and b.scheduled_at > ${at(from)} and b.scheduled_at <= ${at(to)}
      order by b.scheduled_at limit ${LIMIT}`,
  },
  "task.due_soon": {
    subject: "task", ahead: true,
    query: ({ organizationId, from, to, timezone }) => sql`
      select t.id, ${endOfDay(sql`t.due_date`, timezone)}::text as anchor, '{}'::jsonb as data from project_task t
      where t.organization_id = ${organizationId} and t.estado <> 'terminado' and t.archived_at is null and t.due_date is not null
        and ${endOfDay(sql`t.due_date`, timezone)} > ${at(from)} and ${endOfDay(sql`t.due_date`, timezone)} <= ${at(to)}
      order by t.due_date limit ${LIMIT}`,
  },
  "conversation.unanswered": {
    subject: "conversation",
    query: ({ organizationId, from, to }) => sql`
      select c.id, w.anchor::text as anchor, jsonb_build_object('channel', c.channel) as data
      from conversation c
      join contact k on k.id = c.contact_id and k.archived_at is null
      cross join lateral (
        select min(m.created_at) as anchor from message m
        where m.organization_id = c.organization_id and m.conversation_id = c.id and m.direction = 'in'
          and m.created_at > coalesce((
            select max(o.created_at) from message o
            where o.organization_id = c.organization_id and o.conversation_id = c.id and o.direction = 'out' and o.status <> 'failed'
          ), '-infinity'::timestamp)
      ) w
      where c.organization_id = ${organizationId} and c.is_test = false and c.last_inbound_at >= ${at(from)}
        and w.anchor >= ${at(from)} and w.anchor <= ${at(to)}
      order by w.anchor limit ${LIMIT}`,
  },
  "task.overdue": {
    subject: "task",
    query: ({ organizationId, from, to, timezone }) => sql`
      select t.id, ${endOfDay(sql`t.due_date`, timezone)}::text as anchor, '{}'::jsonb as data from project_task t
      where t.organization_id = ${organizationId} and t.estado <> 'terminado' and t.archived_at is null and t.due_date is not null
        and ${endOfDay(sql`t.due_date`, timezone)} between ${at(from)} and ${at(to)}
      order by t.due_date limit ${LIMIT}`,
  },
  "charge.overdue": {
    subject: "charge",
    query: ({ organizationId, from, to, timezone }) => sql`
      select h.id, ${endOfDay(sql`h.due_date`, timezone)}::text as anchor, '{}'::jsonb as data from charge h
      where h.organization_id = ${organizationId} and h.status in ('pendiente', 'parcial') and h.due_date is not null
        and ${endOfDay(sql`h.due_date`, timezone)} between ${at(from)} and ${at(to)}
      order by h.due_date limit ${LIMIT}`,
  },
};

const quotesExpiring = (organizationId: string, now: string, until: string) => sql`
  select q.id, q.valid_until::text as anchor, '{}'::jsonb as data from quote q
  where q.organization_id = ${organizationId} and q.status in ('sent', 'viewed') and q.archived_at is null
    and q.valid_until > ${at(now)} and q.valid_until <= ${at(until)}
  order by q.valid_until limit ${LIMIT}`;

/** Revisa las reglas por tiempo. Un turno en la base evita que dos procesos la hagan a la vez. */
export async function scanOnce(now = new Date()): Promise<number> {
  const organizations = await getDb().select({ id: schema.organization.id }).from(schema.organization);
  for (const { id } of organizations) await ensureNotificationDefaults(id);

  return getDb().transaction(async (tx) => {
    const [lock] = (await tx.execute(sql`select pg_try_advisory_xact_lock(${LOCK_KEY}) as ok`)) as unknown as { ok: boolean }[];
    if (!lock?.ok) return 0;
    const rules = await tx.select().from(schema.alertRule)
      .where(and(eq(schema.alertRule.active, true), sql`${schema.alertRule.thresholdMinutes} is not null`));
    let created = 0;
    for (const rule of rules) {
      const type = rule.eventType as EventType;
      const threshold = rule.thresholdMinutes! * 60_000;
      const scan = SCANS[type];
      let query: SQL | null = null;
      if (type === "quote.expiring") {
        query = quotesExpiring(rule.organizationId, now.toISOString(), new Date(now.getTime() + threshold).toISOString());
      } else if (scan) {
        // Una regla que acaba de nacer no avisa de lo que ya había pasado antes de ella.
        const since = Math.max(now.getTime() - threshold - LOOKBACK_MS, scan.fromNow ? rule.createdAt.getTime() - threshold : 0);
        const until = now.getTime() - threshold;
        if (!scan.ahead && since >= until) continue;
        query = scan.query({
          organizationId: rule.organizationId,
          from: new Date(scan.ahead ? now.getTime() : since).toISOString(),
          to: new Date(scan.ahead ? now.getTime() + threshold : until).toISOString(),
          timezone: (await getBusinessSettings(rule.organizationId)).timezone,
        });
      }
      if (!query) continue;
      const found = (await tx.execute(query)) as unknown as Found[];
      if (found.length === 0) continue;
      const rows = await tx.insert(schema.appEvent).values(found.map((item) => eventRow({
        organizationId: rule.organizationId, type, ruleId: rule.id, actorUserId: null, severity: rule.priority,
        subject: { type: scan?.subject ?? "quote", id: item.id }, data: item.data,
        dedupeKey: `${rule.id}:${item.id}:${item.anchor}`,
      }, now))).onConflictDoNothing().returning({ id: schema.appEvent.id });
      created += rows.length;
    }
    return created;
  });
}
