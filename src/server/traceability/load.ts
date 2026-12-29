import { reachedUsAsC } from "@/server/prospects";
import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { joinPeople, type TraceCampaign, type TraceFacts, type TraceMoney, type TracePerson, type TraceProject, type TraceQuote, type TraceSpend, type TraceTouch } from "@/lib/trace-report";
import { getGoogleAdsDashboard } from "@/server/ads/google-ads-dashboard";
import { notLab } from "@/server/distribution/metrics";

/** Las fechas viajan como milisegundos: la base guarda UTC sin zona. */
const ms = (column: string) => sql.raw(`(extract(epoch from ${column}) * 1000)::float8`);
const at = (value: number) => sql`${new Date(value).toISOString()}::timestamp`;

export type TraceSpendState = { meta: "real" | "empty"; google: "real" | "empty" | "configured" | "disconnected" | "error"; googleMessage: string | null };

/**
 * Los registros del reporte. `advisorId` limita todo a los contactos de esa
 * persona; sin permiso de finanzas no se leen cobros, montos de negociaciones
 * ni inversión: lo que no se debe ver no sale del servidor.
 */
export async function loadTrace(organizationId: string, range: { from: number; to: number }, period: string, options: { advisorId: string | null; money: boolean; invest: boolean }): Promise<{ facts: TraceFacts; spendState: TraceSpendState }> {
  const org = organizationId;
  const { advisorId, money, invest } = options;
  const inside = (column: string) => sql`${sql.raw(column)} >= ${at(range.from)} and ${sql.raw(column)} <= ${at(range.to)}`;
  const google = invest ? getGoogleAdsDashboard(org, period) : null;
  const facts = await getDb().transaction(async (db): Promise<TraceFacts> => {
    await db.execute(sql`set local statement_timeout = '15s'`);
    /** De quién es un cobro: lo dice el pago, su cuenta, su expediente o su proyecto. */
    const paymentContact = sql`coalesce(p.contact_id, ch.contact_id, x.contact_id, pr.contact_id)`;
    const paymentFrom = sql`payment p
      left join charge ch on ch.id = p.charge_id and ch.organization_id = ${org}
      left join expediente x on x.id = p.expediente_id and x.organization_id = ${org}
      left join project pr on pr.id = p.project_id and pr.organization_id = ${org}`;
    const found = await db.execute<{ id: string }>(sql`
      select c.id from contact c where c.organization_id = ${org} and ${notLab} and ${reachedUsAsC} ${advisorId ? sql`and c.assigned_user_id = ${advisorId}` : sql``}
        and (${inside("c.created_at")} or (${inside("c.closed_at")})
          or exists (select 1 from quote q where q.organization_id = ${org} and q.contact_id = c.id and q.archived_at is null and ((${inside("q.accepted_at")}) or (q.status = 'sent' and ${inside("q.created_at")})))
          or exists (select 1 from expediente e where e.organization_id = ${org} and e.contact_id = c.id and ${inside("e.closed_at")})
          or c.id in (select ${paymentContact} from ${paymentFrom} where p.organization_id = ${org} and ${inside("p.fecha")}))`);
    // La otra ficha de una persona confirmada entra aunque sea de antes: si no, contaría como prospecto nuevo.
    const links = (await db.execute<{ a: string; b: string }>(sql`
      select m.contact_a_id as a, m.contact_b_id as b from contact_match m
        join contact ca on ca.id = m.contact_a_id and ca.organization_id = ${org} join contact cb on cb.id = m.contact_b_id and cb.organization_id = ${org}
      where m.organization_id = ${org} and m.decision = 'misma_persona' ${advisorId ? sql`and ca.assigned_user_id = ${advisorId} and cb.assigned_user_id = ${advisorId}` : sql``}`)).map((row): [string, string] => [row.a, row.b]);
    const wanted = new Set(found.map((row) => row.id));
    for (let size = -1; size !== wanted.size;) {
      size = wanted.size;
      for (const [a, b] of links) if (wanted.has(a) || wanted.has(b)) wanted.add(a).add(b);
    }
    const ids = sql`(select jsonb_array_elements_text(${JSON.stringify([...wanted])}::jsonb))`;
    const people = await db.execute<Omit<TracePerson, "touches">>(sql`
      with qualified_from as (
        select pipeline, min(position) as position from pipeline_stage where organization_id = ${org} and kind = 'qualified' group by 1
      ), reached as (
        select l.contact_id, l.stage_id, coalesce(l.qualified_at, l.created_at) as at from lead l where l.organization_id = ${org} and l.archived_at is null and l.contact_id in ${ids}
        union all
        select e.contact_id, e.to_stage_id, e.occurred_at from lead_stage_event e where e.organization_id = ${org} and e.contact_id in ${ids}
      ), progress as (
        select r.contact_id, min(r.at) filter (where s.kind in ('won', 'qualified') or (s.kind <> 'lost' and s.position >= q.position)) as qualified_at
        from reached r join pipeline_stage s on s.id = r.stage_id and s.organization_id = ${org} left join qualified_from q on q.pipeline = s.pipeline group by 1
      )
      select c.id, coalesce(nullif(trim(c.name), ''), c.phone, 'Contacto sin nombre') as name, c.archived_at is not null as archived, ${ms("c.created_at")} as "createdAt",
        c.assigned_user_id as "advisorId", case when c.assigned_user_id is not null then coalesce(u.name, 'Ya no está en el equipo') end as advisor,
        coalesce(
          (select h.name from acquisition_channel h where h.id = c.acquisition_channel_id and h.organization_id = ${org}),
          (select h.name from attribution_event a join acquisition_channel h on h.id = a.channel_id and h.organization_id = ${org} where a.organization_id = ${org} and a.contact_id = c.id order by a.occurred_at, a.id limit 1),
          case when exists (select 1 from attribution_event a where a.organization_id = ${org} and a.contact_id = c.id and a.medium = 'sitio_web') then 'Sitio web' end) as source,
        (select ${ms("min(v.created_at)")} from conversation v where v.organization_id = ${org} and v.contact_id = c.id and v.is_test = false) as "conversationAt",
        (select ${ms("min(l.created_at)")} from lead l where l.organization_id = ${org} and l.contact_id = c.id and l.archived_at is null) as "opportunityAt",
        ${ms("coalesce(g.qualified_at, c.customer_since)")} as "qualifiedAt", ${ms("c.closed_at")} as "closedAt",
        array(select distinct x.name from (
          select trim(c.ficha ->> 'propiedad_interes') as name union all
          select trim(i.name) from quote q join quote_item i on i.quote_id = q.id and i.organization_id = ${org} where q.organization_id = ${org} and q.contact_id = c.id and q.archived_at is null
        ) x where nullif(x.name, '') is not null) as products
      from contact c left join progress g on g.contact_id = c.id left join "user" u on u.id = c.assigned_user_id
      where c.organization_id = ${org} and c.id in ${ids}`);
    // Dos fichas que el equipo confirmó como la misma persona comparten recorrido.
    const touches = await db.execute<TraceTouch & { contactId: string }>(sql`
      with same as (
        select t.id as contact_id, t.id as from_id from contact t where t.organization_id = ${org} and t.id in ${ids}
        union select contact_a_id, contact_b_id from contact_match where organization_id = ${org} and decision = 'misma_persona' and contact_a_id in ${ids}
        union select contact_b_id, contact_a_id from contact_match where organization_id = ${org} and decision = 'misma_persona' and contact_b_id in ${ids}
      )
      select s.contact_id as "contactId", a.id, ${ms("a.occurred_at")} as at, a.platform, a.source, a.click_id_type as "clickType", a.campaign_external_id as "campaignExternalId", a.campaign_id as "campaignId",
        a.campaign_name as "campaignName", a.utm_campaign as "utmCampaign", a.ad_external_id as "adExternalId", coalesce(cr.name, a.ad_name) as "adName", st.name as "adSetName", a.click_id as "clickId"
      from same s join attribution_event a on a.contact_id = s.from_id and a.organization_id = ${org}
        left join ad_creative cr on cr.organization_id = ${org} and cr.external_id = a.ad_external_id
        left join ad_set st on st.id = cr.ad_set_id and st.organization_id = ${org}
      order by a.occurred_at, a.id`);
    const quotes = await db.execute<TraceQuote>(sql`
      select q.id, q.quote_number as number, q.contact_id as "contactId", q.status, q.total::float8 as cents, q.currency, ${ms("q.created_at")} as "createdAt", ${ms("q.accepted_at")} as "acceptedAt"
      from quote q where q.organization_id = ${org} and q.archived_at is null
        and (q.contact_id in ${ids} ${advisorId ? sql`` : sql`or (q.contact_id is null and ((${inside("q.accepted_at")}) or (q.status = 'sent' and ${inside("q.created_at")})))`})`);
    const closings = await db.execute<TraceMoney>(sql`
      select e.id, e.contact_id as "contactId", ${ms("e.closed_at")} as at, ${money ? sql`g.cents` : sql`null::float8`} as cents, ${money ? sql`coalesce(g.currency, 'MXN')` : sql`'MXN'`} as currency, 'Negociación ' || e.title as label, '/expedientes' as href
      from expediente e ${money ? sql`left join lateral (select p.currency, sum(p.monto)::float8 as cents from payment p where p.organization_id = ${org} and p.expediente_id = e.id group by 1 order by p.currency = 'MXN' desc, 1 limit 1) g on true` : sql``} where e.organization_id = ${org} and e.status = 'cerrado' and e.closed_at is not null
        and (e.contact_id in ${ids} ${advisorId ? sql`` : sql`or (e.contact_id is null and ${inside("e.closed_at")})`})
      union all
      -- Cierre registrado a mano: vale lo que se va a cobrar por él, no el precio de la propiedad. Con cotización, la venta es la cotización.
      select k.id, k.contact_id, ${ms("k.closed_at")}, ${money ? sql`(select sum(h.total_amount)::float8 from charge h where h.organization_id = ${org} and h.closing_id = k.id and h.status <> 'cancelado')` : sql`null::float8`}, k.currency, 'Cierre' || coalesce(' de ' || y.name, ''), '/contacts?contact=' || k.contact_id
      from closing k left join catalog_product y on y.id = k.product_id and y.organization_id = ${org}
      where k.organization_id = ${org} and k.voided_at is null and k.quote_id is null and k.contact_id in ${ids}`);
    const payments = money ? await db.execute<TraceMoney>(sql`
      select * from (
        select p.id, ${paymentContact} as "contactId", ${ms("p.fecha")} as at, p.monto::float8 as cents, p.currency, coalesce(nullif(trim(p.referencia), ''), ch.concept, 'Pago') as label
        from ${paymentFrom} where p.organization_id = ${org}
      ) paid where paid."contactId" in ${ids} ${advisorId ? sql`` : sql`or (paid."contactId" is null and paid.at >= ${range.from} and paid.at <= ${range.to})`}`) : [];
    const campaigns = await db.execute<TraceCampaign>(sql`select id, platform, external_id as "externalId", name from campaign where organization_id = ${org}`);
    const projects = money ? await db.execute<TraceProject>(sql`
      select p.id, p.name, p.contact_id as "contactId", c.name as client, coalesce(nullif(trim(p.service), ''), nullif(trim(p.project_type_label), '')) as service, p.estado as status, p.avance as progress,
        u.name as advisor, ${ms("p.start_date")} as "startAt", ${ms("p.end_date")} as "endAt",
        (select count(*)::int from project_task t where t.organization_id = ${org} and t.project_id = p.id and t.archived_at is null) as tasks,
        (select count(*)::int from project_task t where t.organization_id = ${org} and t.project_id = p.id and t.archived_at is null and t.estado = 'terminado') as "tasksDone",
        coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'cents', q.total)) from project_quote pq join quote q on q.id = pq.quote_id and q.organization_id = ${org} where pq.organization_id = ${org} and pq.project_id = p.id and q.status = 'accepted' and q.currency = 'MXN'), '[]') as quotes,
        coalesce((select jsonb_agg(jsonb_build_object('id', y.id, 'cents', y.monto)) from payment y where y.organization_id = ${org} and y.currency = 'MXN' and (y.project_id = p.id or y.charge_id in (
          select ch.id from charge ch left join project_quote pq on pq.quote_id = ch.quote_id and pq.organization_id = ${org} and pq.project_id = p.id where ch.organization_id = ${org} and ch.currency = 'MXN' and (ch.project_id = p.id or pq.id is not null)))), '[]') as payments,
        coalesce((select sum(g.monto) from expense g where g.organization_id = ${org} and g.currency = 'MXN' and g.project_id = p.id), 0)::float8 as "expenseCents",
        coalesce((select sum(h.minutes) from project_time_entry h where h.organization_id = ${org} and h.project_id = p.id), 0)::float8 as minutes,
        b.amount_cents::float8 as "budgetCents", b.minutes as "budgetMinutes", b.hourly_cost_cents::float8 as "hourlyCostCents"
      from project p left join contact c on c.id = p.contact_id and c.organization_id = ${org} left join "user" u on u.id = p.assigned_user_id
        left join project_budget b on b.project_id = p.id and b.organization_id = ${org}
      where p.organization_id = ${org} and p.archived_at is null ${advisorId ? sql`and p.assigned_user_id = ${advisorId}` : sql``}`) : [];
    const spend = invest ? await db.execute<TraceSpend>(sql`
      select platform, campaign_external_id as "externalId", coalesce((array_agg(campaign_name order by date_start desc) filter (where campaign_name is not null))[1], campaign_external_id) as name,
        currency, sum(spend_cents)::float8 as cents, sum(clicks)::float8 as clicks
      from campaign_insight where organization_id = ${org} and date_start >= ${new Date(range.from).toISOString().slice(0, 10)}::date and date_start <= ${new Date(range.to).toISOString().slice(0, 10)}::date
      group by 1, 2, currency`) : [];
    const byContact = new Map<string, TraceTouch[]>();
    for (const { contactId, ...touch } of touches) byContact.set(contactId, [...(byContact.get(contactId) ?? []), touch]);
    return joinPeople({
      people: [...people].map((person) => ({ ...person, touches: byContact.get(person.id) ?? [] })),
      quotes: [...quotes], closings: [...closings], payments: [...payments], campaigns: [...campaigns], projects: [...projects], spend: [...spend].filter((row) => row.cents > 0 || row.clicks > 0),
    }, links);
  });
  const saved = facts.spend.filter((row) => row.platform === "google_ads");
  const others = facts.spend.filter((row) => row.platform !== "google_ads");
  const meta = others.length ? "real" as const : "empty" as const;
  const ads = await google;
  // Recién leído gana; si Google no contesta, queda lo guardado cada día. Nunca los dos: sería contar doble.
  const live = ads?.metrics?.campaigns.map((row) => ({ platform: "google_ads", externalId: row.id, name: row.name, currency: ads.metrics!.currency, cents: row.spend, clicks: row.clicks }));
  facts.spend = [...others, ...(live ?? saved)];
  return { facts, spendState: { meta, google: !ads || ads.status === "disconnected" ? "disconnected" : ads.status === "error" || ads.status === "configured" ? ads.status : ads.metrics?.campaigns.length ? "real" : "empty", googleMessage: ads?.message ?? null } };
}
