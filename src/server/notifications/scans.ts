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
const SCANS: Partial<Record<EventType, { subject: string; query: (range: Range) => SQL }>> = {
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
        query = scan.query({
          organizationId: rule.organizationId,
          from: new Date(now.getTime() - threshold - LOOKBACK_MS).toISOString(),
          to: new Date(now.getTime() - threshold).toISOString(),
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
