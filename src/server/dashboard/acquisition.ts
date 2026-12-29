import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import type { AcquisitionGroup } from "@/lib/acquisition-report";
import { humanActivity, notLab } from "@/server/distribution/metrics";
import { dashboardRange } from "./metrics";

/**
 * Prospectos que entraron en el período, agrupados por canal, campaña y asesor.
 * `advisorId` limita todo a los contactos de esa persona; `onlyContacts`, a los de un segmento.
 */
export async function acquisitionGroups(organizationId: string, period: string, timezone: string, advisorId: string | null, onlyContacts: string[] | null = null, now = new Date()): Promise<AcquisitionGroup[]> {
  const range = dashboardRange(period, now, timezone);
  return getDb().transaction(async (db) => {
    await db.execute(sql`set local statement_timeout = '15s'`);
    const rows = await db.execute(sql`
      with people as (
        select c.id, c.assigned_user_id, c.customer_since, c.created_at, c.ficha, c.acquisition_channel_id
        from contact c
        where c.organization_id = ${organizationId} and c.archived_at is null
          and ${notLab}
          and c.created_at >= ${range.from.toISOString()}::timestamp and c.created_at <= ${range.to.toISOString()}::timestamp
          ${advisorId ? sql`and c.assigned_user_id = ${advisorId}` : sql``}
          ${onlyContacts ? sql`and c.id in (select jsonb_array_elements_text(${JSON.stringify(onlyContacts)}::jsonb))` : sql``}
      ), qualified_from as (
        select pipeline, min(position) as position from pipeline_stage
        where organization_id = ${organizationId} and kind = 'qualified' group by 1
      ), reached as (
        select l.contact_id, l.stage_id from lead l where l.organization_id = ${organizationId} and l.archived_at is null and l.contact_id in (select id from people)
        union
        select e.contact_id, e.to_stage_id from lead_stage_event e where e.organization_id = ${organizationId} and e.contact_id in (select id from people)
      ), progress as (
        select r.contact_id, bool_or(s.kind = 'won') as won,
          bool_or(s.kind in ('won', 'qualified') or (s.kind <> 'lost' and s.position >= q.position)) as qualified
        from reached r join pipeline_stage s on s.id = r.stage_id and s.organization_id = ${organizationId}
        left join qualified_from q on q.pipeline = s.pipeline group by 1
      ), detail as (
        select p.*, coalesce(g.won, false) or p.customer_since is not null as is_won, coalesce(g.qualified, false) as is_qualified,
          exists (select 1 from booking b where b.organization_id = ${organizationId} and b.contact_id = p.id and b.is_test = false and b.status <> 'cancelada') as has_booking,
          exists (select 1 from ${humanActivity(organizationId)} h where h.contact_id = p.id and h.at >= p.created_at) as is_followed,
          nullif(trim(p.ficha ->> 'propiedad_interes'), '') as property,
          (select coalesce(nullif(trim(a.campaign_name), ''), nullif(trim(a.utm_campaign), '')) from attribution_event a
            where a.organization_id = ${organizationId} and a.contact_id = p.id
              and coalesce(nullif(trim(a.campaign_name), ''), nullif(trim(a.utm_campaign), '')) is not null
            order by a.occurred_at, a.id limit 1) as campaign,
          coalesce(
            (select h.name from acquisition_channel h where h.id = p.acquisition_channel_id and h.organization_id = ${organizationId}),
            (select h.name from attribution_event a join acquisition_channel h on h.id = a.channel_id and h.organization_id = ${organizationId}
              where a.organization_id = ${organizationId} and a.contact_id = p.id order by a.occurred_at, a.id limit 1),
            case when exists (select 1 from attribution_event a where a.organization_id = ${organizationId} and a.contact_id = p.id and a.medium = 'sitio_web') then 'Sitio web' end,
            'Sin origen registrado') as channel
        from people p left join progress g on g.contact_id = p.id
      )
      select d.channel, d.campaign, d.property, d.assigned_user_id as "advisorId",
        case when d.assigned_user_id is null then 'Sin asesor' else coalesce(u.name, 'Ya no está en el equipo') end as advisor,
        count(*)::int as prospects, count(*) filter (where d.is_qualified or d.is_won)::int as qualified,
        count(d.assigned_user_id)::int as assigned, count(*) filter (where d.is_followed)::int as followed, count(*) filter (where d.has_booking)::int as appointments,
        count(*) filter (where d.is_won)::int as won
      from detail d left join "user" u on u.id = d.assigned_user_id
      group by d.channel, d.campaign, d.property, d.assigned_user_id, u.name`);
    return [...rows] as unknown as AcquisitionGroup[];
  });
}
