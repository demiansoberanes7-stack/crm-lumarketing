import { and, eq, sql, type SQL } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import type { EventType } from "@/lib/notifications/catalog";
import { getBusinessSettings } from "@/server/business-settings";
import { endOfDay, taskHasTime } from "@/server/outcomes/moment";
import { ensureNotificationDefaults } from "./defaults";
import { eventRow } from "./events";

/** Al encender el módulo solo se avisa de lo reciente, no de años de atrasos. */
const LOOKBACK_MS = 3 * 86_400_000;
const LIMIT = 200;
const LOCK_KEY = 725_025;
/** Lo que Markitos tiene para contestar antes de avisarle a una persona. */
export const AI_HEAD_START_MS = 30_000;
/** Holgura de una regla «al momento»: el reloj de la base puede ir un poco adelante. */
const CLOCK_SLACK_MS = 5_000;

type Found = { id: string; anchor: string; data: Record<string, unknown> };
type Range = { organizationId: string; from: string; to: string; timezone: string };
const at = (value: string) => sql`${value}::timestamp`;

/** Lo que se dio de alta en una tabla. */
const created = (table: "property_offer" | "contract_document", { organizationId, from, to }: Range) => sql`
  select c.id, c.created_at::text as anchor, '{}'::jsonb as data from ${sql.identifier(table)} c
  where c.organization_id = ${organizationId} and c.created_at between ${at(from)} and ${at(to)} order by c.created_at limit ${LIMIT}`;

/** Negocios cuyo último día pagado o de prueba termina en el rango. Es de toda la instancia. */
const subscriptions = ({ from, to, timezone }: Range) => {
  const ends = endOfDay(sql`(case when s.status = 'prueba' then s.trial_ends_on else s.paid_until end)`, timezone);
  return sql`
    select s.organization_id as id, ${ends}::text as anchor, '{}'::jsonb as data from saas_subscription s
    where s.status <> 'suspendido' and (case when s.status = 'prueba' then s.trial_ends_on else s.paid_until end) is not null
      and ${ends} > ${at(from)} and ${ends} <= ${at(to)} order by 2 limit ${LIMIT}`;
};

/** Insumos con existencia capturada que cumplen `having`; cuenta desde su último cambio. */
const supplies = (organizationId: string, from: string, to: string, having: SQL) => sql`
  select m.id, greatest(max(v.created_at), m.updated_at)::text as anchor, jsonb_build_object('quedan', coalesce(sum(v.quantity_delta), 0)::float8) as data
  from modulo_insumos_material m left join modulo_insumos_movement v on v.material_id = m.id and v.organization_id = m.organization_id
  where m.organization_id = ${organizationId} and m.active = true and m.inventory_initialized_at is not null
  group by m.id having ${having} and greatest(max(v.created_at), m.updated_at) between ${at(from)} and ${at(to)}
  order by m.id limit ${LIMIT}`;

/**
 * Cada consulta devuelve el momento exacto en que empezó la espera (`anchor`).
 * Con él se arma la clave que impide avisar dos veces de lo mismo, y por eso
 * un mensaje nuevo del cliente tras la respuesta sí vuelve a contar.
 */
const SCANS: Partial<Record<EventType, { subject: string; ahead?: true; fromNow?: true; query: (range: Range) => SQL }>> = {
  "supply.low": {
    subject: "supply",
    query: ({ organizationId, from, to }) => supplies(organizationId, from, to, sql`coalesce(sum(v.quantity_delta), 0) > 0 and coalesce(sum(v.quantity_delta), 0) <= m.minimum_quantity`),
  },
  "supply.out": {
    subject: "supply",
    query: ({ organizationId, from, to }) => supplies(organizationId, from, to, sql`coalesce(sum(v.quantity_delta), 0) <= 0`),
  },
  "production.created": {
    subject: "production", fromNow: true,
    query: ({ organizationId, from, to }) => sql`
      select p.id, p.created_at::text as anchor, jsonb_build_object('pieces', p.pieces) as data from modulo_insumos_production p
      where p.organization_id = ${organizationId} and p.archived_at is null and p.created_at between ${at(from)} and ${at(to)} limit ${LIMIT}`,
  },
  "branch.product_out": {
    subject: "branch_product", fromNow: true,
    query: ({ organizationId, from, to }) => sql`
      select i.id, i.updated_at::text as anchor, '{}'::jsonb as data from branch_inventory i join branch b on b.id = i.branch_id and b.active = true
      where i.organization_id = ${organizationId} and i.quantity <= 0 and i.updated_at > i.created_at + interval '1 second' and i.updated_at between ${at(from)} and ${at(to)} limit ${LIMIT}`,
  },
  "offer.created": { subject: "offer", fromNow: true, query: (range) => created("property_offer", range) },
  "contract.created": { subject: "contract", fromNow: true, query: (range) => created("contract_document", range) },
  "review.created": {
    subject: "review", fromNow: true,
    query: ({ organizationId, from, to }) => sql`
      select r.id, r.create_time::text as anchor, jsonb_build_object('rating', r.rating) as data from google_business_review r
      where r.organization_id = ${organizationId} and r.create_time between ${at(from)} and ${at(to)} limit ${LIMIT}`,
  },
  "contact.customer": {
    subject: "contact", fromNow: true,
    query: ({ organizationId, from, to }) => sql`
      select k.id, k.customer_since::text as anchor, '{}'::jsonb as data from contact k
      where k.organization_id = ${organizationId} and k.archived_at is null and k.is_draft = false and k.customer_since between ${at(from)} and ${at(to)}
      order by k.customer_since limit ${LIMIT}`,
  },
  "contact.birthday": {
    // La fecha se captura como texto: solo cuenta la que viene completa. El 29 de febrero se festeja el 28.
    subject: "contact", ahead: true,
    query: ({ organizationId, from, to, timezone }) => sql`
      select b.id, b.day::text as anchor, '{}'::jsonb as data from (
        select k.id, (((y.year || '-' || case when substr(k.birth_date, 6, 5) = '02-29' then '02-28' else substr(k.birth_date, 6, 5) end)::date)::timestamp at time zone ${timezone}) at time zone 'UTC' as day
        from contact k cross join lateral (values (extract(year from ${at(from)})::int), (extract(year from ${at(from)})::int + 1)) y(year)
        where k.organization_id = ${organizationId} and k.archived_at is null and k.birth_date ~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|1[0-9]|2[0-8])'
           or k.organization_id = ${organizationId} and k.archived_at is null and k.birth_date ~ '^[0-9]{4}-(02-29|(0[13-9]|1[0-2])-(29|30)|(0[13578]|1[02])-31)'
      ) b where b.day > ${at(from)} and b.day <= ${at(to)} order by b.day limit ${LIMIT}`,
  },
  "email.received": {
    // Uno por buzón, no uno por correo.
    subject: "mailbox", fromNow: true,
    query: ({ organizationId, from, to }) => sql`
      select e.account_id as id, max(e.created_at)::text as anchor, '{}'::jsonb as data from email_message e
      where e.organization_id = ${organizationId} and e.direction = 'inbound' and e.seen = false and e.archived_at is null and e.created_at between ${at(from)} and ${at(to)}
      group by e.account_id limit ${LIMIT}`,
  },
  "comment.created": {
    subject: "comment", fromNow: true,
    query: ({ organizationId, from, to }) => sql`
      select c.id, c.created_at::text as anchor, '{}'::jsonb as data from social_comment c
      where c.organization_id = ${organizationId} and c.replied_at is null and c.created_at between ${at(from)} and ${at(to)}
      order by c.created_at limit ${LIMIT}`,
  },
  "charge.due_soon": {
    subject: "charge", ahead: true,
    query: ({ organizationId, from, to, timezone }) => sql`
      select h.id, ${endOfDay(sql`h.due_date`, timezone)}::text as anchor, '{}'::jsonb as data from charge h
      where h.organization_id = ${organizationId} and h.status in ('pendiente', 'parcial') and h.due_date is not null
        and ${endOfDay(sql`h.due_date`, timezone)} > ${at(from)} and ${endOfDay(sql`h.due_date`, timezone)} <= ${at(to)}
      order by h.due_date limit ${LIMIT}`,
  },
  "debt.due_soon": {
    subject: "debt", ahead: true,
    query: ({ organizationId, from, to, timezone }) => sql`
      select d.id, ${endOfDay(sql`d.next_payment_date`, timezone)}::text as anchor, '{}'::jsonb as data from company_debt d
      where d.organization_id = ${organizationId} and d.remaining_amount > 0 and d.status not in ('pagada', 'liquidada', 'cancelada') and d.next_payment_date is not null
        and ${endOfDay(sql`d.next_payment_date`, timezone)} > ${at(from)} and ${endOfDay(sql`d.next_payment_date`, timezone)} <= ${at(to)}
      order by d.next_payment_date limit ${LIMIT}`,
  },
  "rent.ending": {
    subject: "rent", ahead: true,
    query: ({ organizationId, from, to, timezone }) => sql`
      select r.id, ${endOfDay(sql`r.end_date`, timezone)}::text as anchor, '{}'::jsonb as data from rental_contract r
      where r.organization_id = ${organizationId} and r.status = 'vigente' and r.end_date is not null
        and ${endOfDay(sql`r.end_date`, timezone)} > ${at(from)} and ${endOfDay(sql`r.end_date`, timezone)} <= ${at(to)}
      order by r.end_date limit ${LIMIT}`,
  },
  "project.due_soon": {
    subject: "project", ahead: true,
    query: ({ organizationId, from, to, timezone }) => sql`
      select p.id, ${endOfDay(sql`p.end_date`, timezone)}::text as anchor, '{}'::jsonb as data from project p
      where p.organization_id = ${organizationId} and p.archived_at is null and p.estado = 'activo' and p.status not in ('terminado', 'completado', 'cancelado') and p.end_date is not null
        and ${endOfDay(sql`p.end_date`, timezone)} > ${at(from)} and ${endOfDay(sql`p.end_date`, timezone)} <= ${at(to)}
      order by p.end_date limit ${LIMIT}`,
  },
  "task.completed": {
    // Terminarla desde su panel también la archiva: igual cuenta. La clave va sin fecha para que editarla después no repita el aviso.
    subject: "task_done", fromNow: true,
    query: ({ organizationId, from, to }) => sql`
      select t.id, 'terminada' as anchor, '{}'::jsonb as data from project_task t
      where t.organization_id = ${organizationId} and t.estado = 'terminado' and t.updated_at between ${at(from)} and ${at(to)}
      order by t.updated_at limit ${LIMIT}`,
  },
  "survey.answered": {
    subject: "project", fromNow: true,
    query: ({ organizationId, from, to }) => sql`
      select s.project_id as id, s.answered_at::text as anchor, jsonb_build_object('overall', s.overall) as data from project_survey s
      where s.organization_id = ${organizationId} and s.answered_at between ${at(from)} and ${at(to)} limit ${LIMIT}`,
  },
  "project.client_note": {
    subject: "project", fromNow: true,
    query: ({ organizationId, from, to }) => sql`
      select n.project_id as id, n.id as anchor, '{}'::jsonb as data from project_client_note n
      where n.organization_id = ${organizationId} and n.created_at between ${at(from)} and ${at(to)} order by n.created_at limit ${LIMIT}`,
  },
  "team.login": {
    subject: "member", fromNow: true,
    query: ({ organizationId, from, to }) => sql`
      select m.id, s.created_at::text as anchor, '{}'::jsonb as data from session s join member m on m.user_id = s.user_id
      where m.organization_id = ${organizationId} and s.created_at between ${at(from)} and ${at(to)} order by s.created_at limit ${LIMIT}`,
  },
  "saas.due_soon": { subject: "subscription", ahead: true, query: subscriptions },
  "saas.overdue": { subject: "subscription", query: subscriptions },
  "backup.failed": {
    // Es de toda la instancia: la regla solo existe en el negocio principal.
    subject: "backup", fromNow: true,
    query: ({ from, to }) => sql`
      select b.id, b.created_at::text as anchor, '{}'::jsonb as data from saas_backup_run b
      where b.status = 'failed' and coalesce(b.finished_at, b.created_at) between ${at(from)} and ${at(to)} limit ${LIMIT}`,
  },
  "conversation.message": {
    subject: "conversation", fromNow: true,
    query: ({ organizationId, from, to }) => sql`
      select c.id, c.last_inbound_at::text as anchor, jsonb_build_object('channel', c.channel) as data
      from conversation c join contact k on k.id = c.contact_id and k.archived_at is null
      where c.organization_id = ${organizationId} and c.is_test = false and c.unread_count > 0 and c.last_inbound_at between ${at(from)} and ${at(to)}
        and (c.last_inbound_at <= ${at(new Date(Date.now() - AI_HEAD_START_MS).toISOString())} or c.ai_enabled = false or c.handoff_at is not null
          or not exists (select 1 from agent_profile a where a.organization_id = c.organization_id and a.enabled = true and not a.disabled_channels ? c.channel))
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
  "booking.unresolved": {
    subject: "booking_follow_up", fromNow: true,
    query: ({ organizationId, from, to }) => sql`
      select b.id, b.scheduled_at::text as anchor, '{}'::jsonb as data from booking b
      where b.organization_id = ${organizationId} and b.is_test = false and b.kind = 'session' and b.status = 'agendada' and b.scheduled_at between ${at(from)} and ${at(to)}
      order by b.scheduled_at limit ${LIMIT}`,
  },
  "task.unresolved": {
    // Solo las que tienen horario; las que tienen nada más día avisan con «Tarea vencida».
    subject: "task_follow_up", fromNow: true,
    query: ({ organizationId, from, to, timezone }) => sql`
      select ${schema.projectTask.id} as id, ${schema.projectTask.endAt}::text as anchor, '{}'::jsonb as data from ${schema.projectTask}
      where ${schema.projectTask.organizationId} = ${organizationId} and ${schema.projectTask.estado} <> 'terminado' and ${schema.projectTask.archivedAt} is null
        and ${taskHasTime(timezone)} and ${schema.projectTask.endAt} between ${at(from)} and ${at(to)}
      order by ${schema.projectTask.endAt} limit ${LIMIT}`,
  },
  "task.overdue": {
    subject: "task_follow_up",
    query: ({ organizationId, from, to, timezone }) => {
      const t = schema.projectTask;
      const due = endOfDay(sql`${t.dueDate}`, timezone);
      return sql`
      select ${t.id} as id, ${due}::text as anchor, '{}'::jsonb as data from ${t}
      where ${t.organizationId} = ${organizationId} and ${t.estado} <> 'terminado' and ${t.archivedAt} is null and ${t.dueDate} is not null
        and not ${taskHasTime(timezone)} and ${due} between ${at(from)} and ${at(to)}
      order by ${t.dueDate} limit ${LIMIT}`;
    },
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

type RuleRow = typeof schema.alertRule.$inferSelect;
type Executor = Pick<ReturnType<typeof getDb>, "execute">;

async function findEvents(db: Executor, rules: RuleRow[], now: Date): Promise<(typeof schema.appEvent.$inferInsert)[]> {
  const rows: (typeof schema.appEvent.$inferInsert)[] = [];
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
      const until = now.getTime() - threshold + (threshold === 0 ? CLOCK_SLACK_MS : 0);
      if (!scan.ahead && since >= until) continue;
      query = scan.query({
        organizationId: rule.organizationId,
        from: new Date(scan.ahead ? now.getTime() : since).toISOString(),
        to: new Date(scan.ahead ? now.getTime() + threshold : until).toISOString(),
        timezone: (await getBusinessSettings(rule.organizationId)).timezone,
      });
    }
    if (!query) continue;
    const found = (await db.execute(query)) as unknown as Found[];
    rows.push(...found.map((item) => eventRow({
      organizationId: rule.organizationId, type, ruleId: rule.id, actorUserId: null, severity: rule.priority,
      subject: { type: scan?.subject ?? "quote", id: item.id }, data: item.data,
      dedupeKey: `${rule.id}:${item.id}:${item.anchor}`,
    }, now)));
  }
  return rows;
}

/** `dedupe_key` es única: encontrar lo mismo dos veces no avisa dos veces. */
async function saveEvents(rows: (typeof schema.appEvent.$inferInsert)[]): Promise<number> {
  let created = 0;
  for (let start = 0; start < rows.length; start += LIMIT) {
    created += (await getDb().insert(schema.appEvent).values(rows.slice(start, start + LIMIT)).onConflictDoNothing().returning({ id: schema.appEvent.id })).length;
  }
  return created;
}

/** Revisa las reglas por tiempo. Un turno en la base evita que dos procesos la hagan a la vez. */
export async function scanOnce(now = new Date()): Promise<number> {
  const organizations = await getDb().select({ id: schema.organization.id }).from(schema.organization);
  for (const { id } of organizations) await ensureNotificationDefaults(id);

  const rows = await getDb().transaction(async (tx) => {
    const [lock] = (await tx.execute(sql`select pg_try_advisory_xact_lock(${LOCK_KEY}) as ok`)) as unknown as { ok: boolean }[];
    if (!lock?.ok) return [];
    const rules = await tx.select().from(schema.alertRule)
      .where(and(eq(schema.alertRule.active, true), sql`${schema.alertRule.thresholdMinutes} is not null`));
    return findEvents(tx, rules, now);
  });
  return saveEvents(rows);
}

/** Lo mismo para un solo evento de un negocio, en cuanto acaba de pasar. */
export async function scanEvent(organizationId: string, type: EventType, now = new Date()): Promise<number> {
  await ensureNotificationDefaults(organizationId);
  const rules = await getDb().select().from(schema.alertRule)
    .where(scoped(schema.alertRule.organizationId, organizationId,
      eq(schema.alertRule.eventType, type), eq(schema.alertRule.active, true), eq(schema.alertRule.thresholdMinutes, 0)));
  return saveEvents(await findEvents(getDb(), rules, now));
}
