import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { EMPTY_METRICS, type AdvisorMetrics, type Distribution } from "@/lib/lead-distribution";
import { addDaysISO, dayIsoInTz, eachDateInRange, weekdayKeyOf } from "@/lib/time/slots";

export type Executor = Pick<ReturnType<typeof getDb>, "execute">;

const now = sql`(now() at time zone 'UTC')`;

/**
 * Atención de una PERSONA a un contacto. Fuera quedan la IA, los flujos
 * automáticos y los envíos masivos: contestar con un robot no es dar seguimiento.
 */
export function humanActivity(organizationId: string) {
  return sql`(
    select n.contact_id, n.created_at as at from contact_note n
      where n.organization_id = ${organizationId} and n.created_by is not null
    union all
    select v.contact_id, m.created_at from message m
      join conversation v on v.id = m.conversation_id and v.organization_id = ${organizationId} and v.is_test = false
      where m.organization_id = ${organizationId} and m.direction = 'out' and m.ai_generated = false and m.origin <> 'ai' and m.status <> 'failed'
        and not exists (select 1 from broadcast_recipient r where r.organization_id = ${organizationId} and r.message_id = m.id)
        and not exists (select 1 from automation_execution e where e.organization_id = ${organizationId} and e.conversation_id = m.conversation_id
          and e.started_at <= m.created_at and coalesce(e.sent_at, e.updated_at) >= m.created_at)
    union all
    select s.contact_id, s.occurred_at from lead_stage_event s
      where s.organization_id = ${organizationId} and s.actor_user_id is not null and s.from_stage_id is not null and s.approximate = false
    union all
    select b.contact_id, b.created_at from booking b
      where b.organization_id = ${organizationId} and b.user_id is not null and b.is_test = false and b.contact_id is not null and b.source = 'manual'
  )`;
}

/**
 * Prospecto por atender: con oportunidad abierta o, si llegó por chat y aún no
 * tiene ninguna, recién asignado.
 */
export const openProspect = (organizationId: string) => sql`(exists (select 1 from lead l join pipeline_stage p on p.id = l.stage_id where l.organization_id = ${organizationId} and l.contact_id = c.id and l.archived_at is null and p.kind = 'open')
  or (c.contact_type = 'prospecto' and c.assigned_at > (now() at time zone 'UTC') - interval '30 days' and not exists (select 1 from lead l where l.organization_id = ${organizationId} and l.contact_id = c.id)))`;

/** Contactos del Laboratorio: solo existen en conversaciones de prueba y jamás se reparten. */
export const notLab = sql`not exists (select 1 from conversation t where t.contact_id = c.id and t.is_test = true)`;

type Row = {
  user_id: string; joined_at: string; active: number; received: number; followed: number; attended: number; response: number | null; converted: number;
  won: number; tasks_due: number; tasks_done: number; last_assigned_at: string | null; days: string[] | null;
};

/** Días hábiles mínimos en el equipo antes de opinar sobre el uso. */
const MIN_DAYS = 3;
const share = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : null);

/** Cifras de cada persona del equipo, solo con lo que el CRM ya guarda. */
export async function advisorMetrics(organizationId: string, schedule: Distribution["schedule"], timezone: string, db: Executor = getDb()): Promise<Map<string, AdvisorMetrics>> {
  const rows = (await db.execute(sql`
    with team as (
      select user_id, min(created_at) as joined_at from member where organization_id = ${organizationId} group by 1
    ), mine as (
      select c.id, c.assigned_user_id as user_id, c.assigned_at,
        ${openProspect(organizationId)} as open,
        exists (select 1 from lead l join pipeline_stage p on p.id = l.stage_id where l.organization_id = ${organizationId} and l.contact_id = c.id and l.archived_at is null and p.kind = 'won') as won
      from contact c where c.organization_id = ${organizationId} and c.archived_at is null and c.assigned_user_id is not null and ${notLab}
    ), activity as materialized (
      select a.contact_id, a.at from ${humanActivity(organizationId)} a where a.at > ${now} - interval '90 days'
    ), seen as (
      select m.id, m.user_id, m.open, m.won, m.assigned_at,
        (select min(a.at) from activity a where a.contact_id = m.id and a.at >= m.assigned_at) as first_at,
        exists (select 1 from activity a where a.contact_id = m.id and a.at > ${now} - interval '7 days') as recent
      from mine m
    ), people as (
      select user_id, count(*) filter (where open)::int as active, count(*) filter (where open and recent)::int as followed,
        count(*) filter (where assigned_at > ${now} - interval '90 days')::int as received,
        count(*) filter (where assigned_at > ${now} - interval '90 days' and first_at is not null)::int as attended,
        count(*) filter (where assigned_at > ${now} - interval '90 days' and won)::int as converted,
        percentile_cont(0.5) within group (order by extract(epoch from first_at - assigned_at) / 60)
          filter (where assigned_at > ${now} - interval '90 days' and first_at is not null) as response
      from seen group by 1
    ), closed as (
      select c.assigned_user_id as user_id, count(distinct s.lead_id)::int as won from lead_stage_event s
      join contact c on c.id = s.contact_id and c.organization_id = ${organizationId}
      join lead l on l.id = s.lead_id join pipeline_stage p on p.id = l.stage_id and p.kind = 'won'
      where s.organization_id = ${organizationId} and s.to_stage_kind = 'won' and s.occurred_at > ${now} - interval '90 days' group by 1
    ), tasks as (
      select assignee_id as user_id, count(*)::int as due, count(*) filter (where estado = 'terminado')::int as done from project_task
      where organization_id = ${organizationId} and archived_at is null and due_date between ${now} - interval '90 days' and ${now} group by 1
    ), received_at as (
      select assigned_user_id as user_id, max(changed_at) as at from contact_assignment_history where organization_id = ${organizationId} group by 1
    ), actions as (
      select created_by as user_id, created_at as at from contact_note where organization_id = ${organizationId}
      union all select actor_user_id, occurred_at from lead_stage_event where organization_id = ${organizationId}
      union all select created_by, created_at from quote where organization_id = ${organizationId}
      union all select user_id, created_at from booking where organization_id = ${organizationId} and is_test = false and source = 'manual'
      union all select created_by, created_at from contact where organization_id = ${organizationId}
      union all select assignee_id, updated_at from project_task where organization_id = ${organizationId} and estado = 'terminado'
      -- Un mensaje no guarda quién lo escribió: se cuenta a quien atiende ese contacto.
      union all select c.assigned_user_id, a.at from activity a join contact c on c.id = a.contact_id and c.organization_id = ${organizationId}
    ), used as (
      select user_id, array_agg(distinct to_char(at at time zone 'UTC' at time zone ${timezone}, 'YYYY-MM-DD')) as days from actions
      where user_id is not null and at > ${now} - interval '16 days' group by 1
    )
    select t.user_id, to_char(t.joined_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as joined_at,
      coalesce(p.active, 0) as active, coalesce(p.received, 0) as received, coalesce(p.followed, 0) as followed, coalesce(p.attended, 0) as attended,
      p.response::float as response, coalesce(p.converted, 0) as converted, coalesce(w.won, 0) as won, coalesce(k.due, 0) as tasks_due, coalesce(k.done, 0) as tasks_done,
      to_char(r.at, 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as last_assigned_at, u.days
    from team t left join people p using (user_id) left join closed w using (user_id) left join tasks k using (user_id)
      left join received_at r using (user_id) left join used u using (user_id)`)) as unknown as Row[];

  const today = dayIsoInTz(new Date(), timezone);
  return new Map(rows.map((row) => {
    const joined = dayIsoInTz(new Date(row.joined_at), timezone);
    const from = [addDaysISO(today, -13), joined].sort().at(-1)!;
    const working = eachDateInRange(from, today).filter((day) => schedule.days.includes(weekdayKeyOf(day, timezone)!));
    const used = new Set(row.days ?? []);
    return [row.user_id, {
      ...EMPTY_METRICS,
      active: row.active,
      received: row.received,
      followUpPct: share(row.followed, row.active),
      responseMinutes: row.response === null ? null : Math.round(row.response),
      attendedPct: share(row.attended, row.received),
      conversionPct: share(row.converted, row.received),
      won: row.won,
      taskPct: share(row.tasks_done, row.tasks_due),
      usePct: working.length < MIN_DAYS ? null : share(working.filter((day) => used.has(day)).length, working.length),
      lastAssignedAt: row.last_assigned_at,
    }];
  }));
}
