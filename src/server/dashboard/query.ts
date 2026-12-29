import { inArray, sql, type SQL } from "drizzle-orm";
import { reachedUs } from "@/server/prospects";
import type { PgColumn } from "drizzle-orm/pg-core";
import { schema } from "@/lib/db";
import { TtlCache } from "@/lib/ttl-cache";
import { limitedQuery } from "@/server/statement-timeout";
import { scoped } from "@/lib/db/tenant";
import { dashboardRange, type DashboardData } from "./metrics";
import { zonedDateInput } from "@/lib/dates";
import { percentageOrNull } from "./attention-metrics";
import { visibleInbox } from "@/server/nav-preferences";
import { ensurePropertyOffersSchema } from "@/server/offers/schema";
import { ensurePipelineSchema } from "@/server/leads/pipeline-schema";

// Aggregate before transferring data to Node. No row caps: financial totals must
// remain exact regardless of the number of contacts, events or transactions.
const list = (query: SQL) => sql`coalesce((select jsonb_agg(item) from (${query}) item), '[]'::jsonb)`;

/** 60s in-memory cache per org+period to avoid re-running the heavy CTE on every visit */
const dashboardCache = new TtlCache<DashboardData>(60_000);
/** Un cierre marcado se ve en el Dashboard al momento, sin esperar el minuto. */
export function forgetDashboard(organizationId: string): void {
  dashboardCache.forget(`${organizationId}:`);
}

export async function queryDashboard(
  orgId: string,
  period: string,
  now = new Date(),
  access?: { userId: string; admin: boolean; timezone?: string }
): Promise<DashboardData> {
  const accessKey = access ? access.admin ? "admin" : `user:${access.userId}` : "all";
  const timezone = access?.timezone ?? "America/Tijuana";
  const cacheKey = `${orgId}:${period}:${accessKey}:${timezone}`;
  return dashboardCache.load(cacheKey, () => readDashboard(orgId, period, now, timezone, access));
}

async function readDashboard(
  orgId: string,
  period: string,
  now: Date,
  timezone: string,
  access?: { userId: string; admin: boolean }
): Promise<DashboardData> {
  const range = dashboardRange(period, now, timezone);
  // Lo pendiente de atender es lo que la Bandeja enseña; la actividad cuenta todo.
  const { channels } = await visibleInbox(orgId);
  const inInbox = inArray(schema.conversation.channel, channels);
  await ensurePropertyOffersSchema();
  await ensurePipelineSchema();
  const from = sql`${range.from.toISOString()}::timestamp`;
  const to = sql`${now.toISOString()}::timestamp`;
  // Los vencimientos se guardan como día (mediodía UTC): se comparan con el día del negocio.
  const today = sql`${zonedDateInput(now, timezone)}::timestamp`;
  const periodDays = ({ "7d": 7, "30d": 30, "90d": 90, "1y": 365 } as Record<string, number>)[period] ?? 30;
  const localNow = sql`${now.toISOString()}::timestamp`;
  const localInstant = sql`${now.toISOString()}::timestamptz`;
  const localDayStart = sql`date_trunc('day', ${localInstant} AT TIME ZONE ${timezone})`;
  const localFrom = sql`((${localDayStart} - (${periodDays - 1} * interval '1 day')) AT TIME ZONE ${timezone}) AT TIME ZONE 'UTC'`;
  const localSevenDaysAgo = sql`(((${localInstant} AT TIME ZONE ${timezone}) - interval '7 days') AT TIME ZONE ${timezone}) AT TIME ZONE 'UTC'`;
  const scope = (table: { organizationId: PgColumn }) => scoped(table.organizationId, orgId);
  const projectAssigneeFilter = access && !access.admin
    ? sql`and assigned_user_id = ${access.userId}`
    : sql``;
  const taskAssigneeFilter = access && !access.admin
    ? sql`and assignee_id = ${access.userId}`
    : sql``;

  // Un asesor ve los importes de sus clientes, no los del negocio.
  const ownContact = (contactId: SQL) => access && !access.admin
    ? sql`and exists (select 1 from contact own_c where own_c.id = ${contactId} and own_c.organization_id = ${orgId} and own_c.assigned_user_id = ${access.userId})`
    : sql``;
  // Datos del negocio que no son de ningún asesor (gastos, correo, errores…).
  const managersOnly = access && !access.admin ? sql`and false` : sql``;
  const ownBooking = access && !access.admin ? sql`and booking.user_id = ${access.userId}` : sql``;

  // Un punto por día, semana o mes según el período, en la hora del negocio.
  const bucket = periodDays <= 30 ? "day" : periodDays <= 90 ? "week" : "month";
  const bucketStep = sql.raw(`interval '1 ${bucket}'`);
  const bucketUnit = sql.raw(`'${bucket}'`);

    // Una sola sentencia ya ve una foto consistente de la base.
    const [row] = await limitedQuery<{ data: DashboardData }>(sql`
      with
      p as (
        select id, name, estado, avance, archived_at, riesgo, stage_id, assigned_user_id, contact_id, created_at, updated_at, start_date, end_date
        from project where ${scope(schema.project)} and created_at <= ${to} ${projectAssigneeFilter}
      ),
      ps as (select id, name from project_stage where ${scope(schema.projectStage)}),
      members as (
        select "user".id, "user".name from member join "user" on "user".id = member.user_id
        where ${scope(schema.member)}
      ),
      active_p as (select * from p where archived_at is null and estado = 'activo'),
      event_order as (
        select project_stage_event.id, project_id, from_stage_id, to_stage_id, from_stage_name,
          project_stage_event.created_at, p.created_at as project_created_at,
          row_number() over (partition by project_id order by project_stage_event.created_at, project_stage_event.id) as rn
        from project_stage_event join p on p.id = project_stage_event.project_id
        where ${scope(schema.projectStageEvent)} and project_stage_event.created_at <= ${to}
      ),
      stays as (
        select *, lag(created_at) over w as previous_at, lag(to_stage_id) over w as previous_stage
        from event_order where rn = 1 or from_stage_id is distinct from to_stage_id
        window w as (partition by project_id order by created_at, id)
      ),
      t as (
        select id, title, estado, updated_at, created_at, due_date, assignee_id, priority from project_task
        where ${scope(schema.projectTask)} and created_at <= ${to}
          and archived_at is null ${taskAssigneeFilter}
      ),
      q_currency as (select id, currency from quote where ${scope(schema.quote)}),
      q_cohort as (
        select currency, status, total, discount_amount, valid_until, created_at, send_channel from quote
        where ${scope(schema.quote)} and archived_at is null and created_at between ${from} and ${to}
          ${ownContact(sql`quote.contact_id`)}
      ),
      q as (select * from q_cohort where currency = 'MXN'),
      q_open as (
        select total from quote where ${scope(schema.quote)} and archived_at is null
          and created_at <= ${to} and currency = 'MXN' and status in ('draft', 'sent')
          and (valid_until is null or valid_until >= ${today})
          ${ownContact(sql`quote.contact_id`)}
      ),
      po as (
        select status, current_amount_cents, currency, created_at from property_offer
        where organization_id = ${orgId} and created_at <= ${to}
          -- Igual que la lista de Ofertas: sin cliente o sin propiedad no es una negociación viva.
          and exists (select 1 from contact where contact.id = property_offer.contact_id and contact.organization_id = ${orgId})
          and exists (select 1 from catalog_product where catalog_product.id = property_offer.property_id and catalog_product.organization_id = ${orgId})
          ${ownContact(sql`property_offer.contact_id`)}
      ),
      c as (
        select charge.id, quote_id, total_amount, paid_amount, charge.created_at, status, due_date, concept
        from charge left join q_currency on q_currency.id = charge.quote_id
        where ${scope(schema.charge)} and charge.currency = 'MXN' and (q_currency.id is null or q_currency.currency = 'MXN')
          ${ownContact(sql`charge.contact_id`)}
      ),
      pay as (
        select charge_id, fecha, monto, metodo, comprobante_url from payment
        where ${scope(schema.payment)} and currency = 'MXN' and fecha >= ${from}
      ),
      future_paid as (select charge_id, sum(monto) as amount from pay where fecha > ${to} group by charge_id),
      balances as (
        select c.id, concept, due_date, greatest(0, total_amount - paid_amount + coalesce(future_paid.amount, 0)) as amount
        from c left join future_paid on future_paid.charge_id = c.id
        where created_at <= ${to} and status <> 'cancelado'
      ),
      pending as (select * from balances where amount > 0),
      income as (
        select * from pay where fecha <= ${to} and
          (charge_id in (select id from c)
            ${access && !access.admin ? sql`` : sql`or charge_id is null`}
            or not exists (select 1 from charge where ${scope(schema.charge)} and charge.id = pay.charge_id) ${managersOnly})
      ),
      exp as (
        select fecha, monto, categoria, proveedor from expense
        where ${scope(schema.expense)} and currency = 'MXN' and fecha between ${from} and ${to} ${managersOnly}
      ),
      -- Lo que no está en pesos se informa aparte, con su moneda: nunca se suma ni se convierte.
      other_money as (
        select currency, sum(income) as income, sum(spent) as spent from (
          select currency, monto as income, 0 as spent from payment
            where ${scope(schema.payment)} and currency <> 'MXN' and fecha between ${from} and ${to}
              ${ownContact(sql`coalesce(payment.contact_id, (select charge.contact_id from charge where charge.id = payment.charge_id))`)}
          union all
          select currency, 0, monto from expense
            where ${scope(schema.expense)} and currency <> 'MXN' and fecha between ${from} and ${to} ${managersOnly}
        ) m group by 1
      ),
      msg_in as (
        select message.conversation_id, message.created_at, conversation.channel
        from message join conversation on conversation.id = message.conversation_id
        where ${scope(schema.message)} and message.direction = 'in' and message.created_at between ${from} and ${to}
          ${ownContact(sql`conversation.contact_id`)}
      ),
      attr as (
        select distinct contact_id from attribution_event
        where ${scope(schema.attributionEvent)} and (campaign_id is not null or attribution_type = 'anuncio')
          and contact_id is not null and occurred_at between ${from} and ${to}
          ${ownContact(sql`attribution_event.contact_id`)}
      ),
      attr_conv as (
        select distinct conversation_id from attribution_event
        where ${scope(schema.attributionEvent)} and (campaign_id is not null or attribution_type = 'anuncio')
          and conversation_id is not null and occurred_at between ${from} and ${to}
          ${ownContact(sql`(select conversation.contact_id from conversation where conversation.id = attribution_event.conversation_id)`)}
      ),
      svc as (
        select service, cost_cents from service_cost
        where ${scope(schema.serviceCost)} and (effective_from is null or effective_from <= ${to}) and (effective_to is null or effective_to >= ${from}) ${managersOnly}
      ),
      auto_err as (
        select count(*) as n from automation_execution
        where ${scope(schema.automationExecution)} ${managersOnly} and created_at >= ${to} - interval '24 hours'
          and (error is not null or status in ('failed', 'error'))
      ),
      ob_fail as (
        select count(*) as n from outbound_delivery
        where ${scope(schema.outboundDelivery)} ${managersOnly} and created_at >= ${to} - interval '24 hours'
          and (status = 'failed' or (last_status_code is not null and last_status_code >= 400) or last_error is not null)
      ),
      capi_fail as (
        select count(*) as n from conversion_event
        where ${scope(schema.conversionEvent)} ${managersOnly} and created_at >= ${to} - interval '24 hours'
          and (error is not null or status = 'error')
      ),
      msg_fail as (
        select count(*) as n from message
        where ${scope(schema.message)} ${managersOnly} and created_at >= ${to} - interval '24 hours'
          and (error is not null or status in ('failed', 'error'))
      ),
      conv as (
        select channel from conversation where ${scope(schema.conversation)}
          and is_test = false and last_message_at between ${from} and ${to}
          ${ownContact(sql`conversation.contact_id`)}
      ),
      latest_conversation_message as (
        select distinct on (message.conversation_id)
          message.conversation_id, message.direction, message.created_at
        from message inner join conversation on conversation.id = message.conversation_id
          and ${scope(schema.conversation)} and conversation.is_test = false
        where ${scope(schema.message)}
        order by message.conversation_id, message.created_at desc, message.id desc
      ),
      waiting_conversations as (
        select conversation.id, latest_conversation_message.created_at as last_in_at
        from latest_conversation_message
        inner join conversation on conversation.id = latest_conversation_message.conversation_id
        inner join contact on contact.id = conversation.contact_id
          and ${scope(schema.contact)}
          ${access && !access.admin ? sql`and contact.assigned_user_id = ${access.userId}` : sql``}
        where latest_conversation_message.direction = 'in'
          and ${scope(schema.conversation)} and conversation.is_test = false and ${inInbox}
      ),
      conversation_first_in as (
        select conversation.id as conversation_id, min(message.created_at) as first_in_at
        from conversation
        inner join contact on contact.id = conversation.contact_id
          and ${scope(schema.contact)}
          ${access && !access.admin ? sql`and contact.assigned_user_id = ${access.userId}` : sql``}
        inner join message on message.conversation_id = conversation.id
          and ${scope(schema.message)} and message.direction = 'in'
        where ${scope(schema.conversation)} and conversation.is_test = false
        group by conversation.id
        having min(message.created_at) >= ${localFrom} and min(message.created_at) <= ${localNow}
      ),
      first_responses as (
        select conversation_first_in.conversation_id, conversation_first_in.first_in_at,
          min(response.created_at) filter (where response.created_at > conversation_first_in.first_in_at) as first_out_at
        from conversation_first_in
        left join message response on response.conversation_id = conversation_first_in.conversation_id
          and response.organization_id = ${orgId} and response.direction = 'out'
        group by conversation_first_in.conversation_id, conversation_first_in.first_in_at
      ),
      reply_metrics as (
        select
          count(*) filter (where first_out_at is not null or first_in_at <= ${localNow} - interval '15 minutes')::int as mature_conversations,
          count(*) filter (where first_out_at is not null and first_out_at <= first_in_at + interval '15 minutes')::int as within_15_minutes
        from first_responses
      ),
      incoming_by_hour as (
        select extract(hour from (message.created_at at time zone 'UTC') at time zone ${timezone})::int as hour, count(*)::int as count
        from message inner join conversation on conversation.id = message.conversation_id
          and ${scope(schema.conversation)} and conversation.is_test = false
        where ${scope(schema.message)} and message.direction = 'in'
          and message.created_at >= ${localFrom} and message.created_at <= ${localNow}
          ${access && !access.admin ? sql`and exists (select 1 from contact where contact.id = conversation.contact_id and ${scope(schema.contact)} and contact.assigned_user_id = ${access.userId})` : sql``}
        group by 1
      ),
      reply_share as (
        select count(*) filter (where ai_generated = true)::int as ai_replies, count(*)::int as all_replies
        from message inner join conversation on conversation.id = message.conversation_id
          and ${scope(schema.conversation)} and conversation.is_test = false
        where ${scope(schema.message)} and message.direction = 'out'
          and message.created_at >= ${localFrom} and message.created_at <= ${localNow}
          ${access && !access.admin ? sql`and exists (select 1 from contact where contact.id = conversation.contact_id and ${scope(schema.contact)} and contact.assigned_user_id = ${access.userId})` : sql``}
      ),
      lead_last_touch as (
        select lead.id,
          greatest(lead.created_at, lead.updated_at, contact.updated_at,
            coalesce(lead.last_activity_at, lead.created_at),
            coalesce((select max(event.occurred_at) from lead_stage_event event
              where event.organization_id = lead.organization_id and event.lead_id = lead.id), lead.created_at),
            coalesce((select max(message.created_at) from message
              inner join conversation on conversation.id = message.conversation_id
                and conversation.organization_id = lead.organization_id and conversation.is_test = false
              where message.organization_id = lead.organization_id and conversation.contact_id = lead.contact_id), lead.created_at),
            coalesce((select max(booking.updated_at) from booking
              where booking.organization_id = lead.organization_id and booking.lead_id = lead.id and booking.is_test = false), lead.created_at)
          ) as touched_at
        from lead
        inner join contact on contact.id = lead.contact_id and contact.organization_id = lead.organization_id
          ${access && !access.admin ? sql`and contact.assigned_user_id = ${access.userId}` : sql``}
        inner join pipeline_stage on pipeline_stage.id = lead.stage_id and pipeline_stage.organization_id = lead.organization_id
        where ${scope(schema.lead)} and lead.archived_at is null
          and pipeline_stage.pipeline = 'prospectos' and pipeline_stage.kind in ('open', 'qualified')
      ),
      leads_needing_followup as (
        select count(*)::int as open_leads,
          count(*) filter (where touched_at <= ${localSevenDaysAgo})::int as count
        from lead_last_touch
      ),
      lead_booking as (
        select count(distinct lead.id)::int as leads,
          count(distinct lead.id) filter (where exists (
            select 1 from booking where booking.organization_id = lead.organization_id
              and booking.lead_id = lead.id and booking.is_test = false and booking.status <> 'cancelada'
          ))::int as with_booking
        from lead inner join contact on contact.id = lead.contact_id and contact.organization_id = lead.organization_id
        where ${scope(schema.lead)} and lead.archived_at is null
          and lead.created_at >= ${localFrom} and lead.created_at <= ${localNow}
          ${access && !access.admin ? sql`and contact.assigned_user_id = ${access.userId}` : sql``}
      ),
      loss_reasons as (
        select case
            when lead_stage_event.loss_reason is null then 'sin_motivo'
            when lead_stage_event.loss_reason = 'no_es_perfil' then 'fuera_de_alcance'
            when lead_stage_event.loss_reason = 'sin_presupuesto' then 'presupuesto_insuficiente'
            when lead_stage_event.loss_reason = 'eligio_otro' then 'eligio_otro_proveedor'
            when lead_stage_event.loss_reason = 'nunca_contesto' then 'no_respondio'
            when lead_stage_event.loss_reason = 'otro' then 'otros'
            when lead_stage_event.loss_reason in ('precio', 'no_respondio', 'no_interesado', 'eligio_otro_proveedor',
              'servicio_no_disponible', 'presupuesto_insuficiente', 'fuera_de_alcance', 'tiempo_entrega',
              'oportunidad_duplicada', 'otros') then lead_stage_event.loss_reason
            else 'otros' end as reason,
          count(*)::int as count
        from lead_stage_event inner join lead on lead.id = lead_stage_event.lead_id and lead.organization_id = lead_stage_event.organization_id
          inner join contact on contact.id = lead.contact_id and contact.organization_id = lead.organization_id
        where ${scope(schema.leadStageEvent)} and lead.archived_at is null and lead_stage_event.to_stage_kind = 'lost'
          and lead_stage_event.occurred_at >= ${localFrom} and lead_stage_event.occurred_at <= ${localNow}
          ${access && !access.admin ? sql`and contact.assigned_user_id = ${access.userId}` : sql``}
        group by 1 order by count(*) desc
      ),
      stage_durations as (
        select coalesce(event.to_stage_name, 'Etapa sin nombre') as stage,
          extract(epoch from (following.occurred_at - event.occurred_at)) / 86400.0 as days,
          (event.approximate or following.approximate) as approximate
        from lead_stage_event event
        inner join lead on lead.id = event.lead_id and lead.organization_id = event.organization_id
        inner join contact on contact.id = lead.contact_id and contact.organization_id = lead.organization_id
        inner join lateral (
          select next_event.occurred_at, next_event.approximate from lead_stage_event next_event
          where next_event.organization_id = event.organization_id and next_event.lead_id = event.lead_id
            and (next_event.occurred_at, next_event.id) > (event.occurred_at, event.id)
          order by next_event.occurred_at, next_event.id limit 1
        ) following on true
        where event.organization_id = ${orgId} and lead.archived_at is null
          and following.occurred_at > event.occurred_at
          and following.occurred_at >= ${localFrom} and following.occurred_at <= ${localNow}
          ${access && !access.admin ? sql`and contact.assigned_user_id = ${access.userId}` : sql``}
      ),
      ct as (
        select id, source, created_at, customer_since, assigned_user_id from contact where ${scope(schema.contact)} ${access && !access.admin ? sql`and assigned_user_id = ${access.userId}` : sql``}
          and archived_at is null and created_at <= ${to} and ${reachedUs()}
      ),
      -- La tarjeta "Clientes" cuenta la cartera persistente, no a cada
      -- remitente que la bandeja dio de alta. ct se conserva para el embudo, que sí
      -- cuenta prospectos.
      clients as (
        select contact.id, contact.source, contact.customer_since, contact.created_at from contact
        where ${scope(schema.contact)} and contact.archived_at is null
          and contact.customer_since is not null
          and contact.customer_since <= ${to} ${access && !access.admin ? sql`and contact.assigned_user_id = ${access.userId}` : sql``}
      ),
      pipeline_leads as (
        select lead.id, lead.contact_id, lead.created_at, pipeline_stage.pipeline, pipeline_stage.kind
        from lead
        inner join pipeline_stage on pipeline_stage.id = lead.stage_id
          and pipeline_stage.organization_id = ${orgId}
        where ${scope(schema.lead)} and lead.archived_at is null and lead.created_at <= ${to} ${ownContact(sql`lead.contact_id`)}
      ),
      -- Un cierre es el que alguien marcó en la ficha; ser cliente o llegar a la última etapa no basta.
      closed_leads as (
        select contact.id as contact_id, contact.created_at, contact.closed_at from contact
        where ${scope(schema.contact)} and contact.archived_at is null and contact.closed_at between ${from} and ${to}
          ${access && !access.admin ? sql`and contact.assigned_user_id = ${access.userId}` : sql``}
      ),
      new_prospects as (
        select count(*) as n from pipeline_leads where pipeline = 'prospectos' and created_at between ${from} and ${to}
      ),
      active_pipeline_leads as (
        select count(*) as n from pipeline_leads where kind in ('open', 'qualified')
      ),
      pipeline_summary as (
        select count(*)::int as total,
          count(*) filter (where pipeline_stage.kind in ('open', 'qualified'))::int as active,
          count(*) filter (where pipeline_stage.kind = 'won')::int as won
        from lead
        inner join pipeline_stage on pipeline_stage.id = lead.stage_id and pipeline_stage.organization_id = ${orgId}
        inner join contact on contact.id = lead.contact_id and contact.organization_id = lead.organization_id
        where ${scope(schema.lead)} and lead.archived_at is null and pipeline_stage.pipeline = 'prospectos'
          ${access && !access.admin ? sql`and contact.assigned_user_id = ${access.userId}` : sql``}
      ),
      -- Estancia de cada lead en cada etapa: desde que entra hasta el siguiente evento.
      stage_intervals as (
        select event.lead_id, coalesce(current_stage.name, event.to_stage_name, 'Sin etapa') as stage,
          event.occurred_at as started_at,
          lead(event.occurred_at) over (partition by event.lead_id order by event.occurred_at, event.id) as ended_at
        from lead_stage_event event
        inner join lead on lead.id = event.lead_id and lead.organization_id = event.organization_id
        inner join contact on contact.id = lead.contact_id and contact.organization_id = lead.organization_id
        left join pipeline_stage current_stage on current_stage.id = event.to_stage_id and current_stage.organization_id = event.organization_id
        where event.organization_id = ${orgId} and lead.archived_at is null
          ${access && !access.admin ? sql`and contact.assigned_user_id = ${access.userId}` : sql``}
      ),
      buckets as (
        select to_char(local_start, 'YYYY-MM-DD') as bucket,
          greatest((local_start at time zone ${timezone}) at time zone 'UTC', ${localFrom}) as start_at,
          least(((local_start + ${bucketStep}) at time zone ${timezone}) at time zone 'UTC', ${localNow}) as end_at
        from generate_series(date_trunc(${bucketUnit}, ${localDayStart} - (${periodDays - 1} * interval '1 day')),
          ${localInstant} at time zone ${timezone}, ${bucketStep}) as series(local_start)
      ),
      -- Foto al cierre de cada punto: cada lead cuenta una vez, en la etapa donde estaba.
      stage_buckets as (
        select buckets.bucket, stage_intervals.stage, count(*)::int as count
        from buckets
        inner join stage_intervals on stage_intervals.started_at <= buckets.end_at
          and (stage_intervals.ended_at is null or stage_intervals.ended_at > buckets.end_at)
        group by 1, 2
      ),
      period_bookings as (
        select booking.status, booking.scheduled_at, booking.user_id from booking
        where ${scope(schema.booking)} and booking.is_test = false and booking.kind = 'session'
          and booking.scheduled_at >= ${localFrom} and booking.scheduled_at <= ${localNow} ${ownBooking}
      ),
      lead_trend as (
        select buckets.bucket,
          (select count(*)::int from ct where customer_since is null and created_at >= buckets.start_at and created_at < buckets.end_at) as prospects,
          (select count(*)::int from period_bookings where status <> 'cancelada' and scheduled_at >= buckets.start_at and scheduled_at < buckets.end_at) as appointments,
          (select count(*)::int from closed_leads where closed_at >= buckets.start_at and closed_at < buckets.end_at) as won
        from buckets
      ),
      advisor_rows as (
        select id, name from members union all select null, 'Sin asignar'
      ),
      advisor_metrics as (
        select advisor_rows.id, advisor_rows.name,
          (select count(*)::int from ct where customer_since is null and created_at >= ${localFrom} and assigned_user_id is not distinct from advisor_rows.id) as prospects,
          (select count(*)::int from pipeline_leads inner join contact on contact.id = pipeline_leads.contact_id
            where pipeline_leads.kind in ('open', 'qualified') and contact.assigned_user_id is not distinct from advisor_rows.id) as active,
          (select count(*)::int from period_bookings where status <> 'cancelada' and user_id is not distinct from advisor_rows.id) as appointments,
          (select count(*)::int from closed_leads inner join contact on contact.id = closed_leads.contact_id
            where contact.assigned_user_id is not distinct from advisor_rows.id) as won
        from advisor_rows where true ${managersOnly}
      ),
      months as (select to_char(m, 'YYYY-MM') as month from generate_series(date_trunc('month', ${from}), ${to}, interval '1 month') m),
      months_local as (select to_char(m, 'YYYY-MM') as month from generate_series(date_trunc('month', ${localFrom}), ${localNow}, interval '1 month') m),
      weeks as (select to_char(w, 'YYYY-MM-DD') as week from generate_series(date_trunc('week', ${from}), ${to}, interval '1 week') w),
      income_month as (select to_char(fecha, 'YYYY-MM') as month, sum(monto) as amount from income group by 1),
      expense_month as (select to_char(fecha, 'YYYY-MM') as month, sum(monto) as amount from exp group by 1),
      income_week as (select to_char(date_trunc('week', fecha), 'YYYY-MM-DD') as week, sum(monto) as amount from income group by 1),
      expense_week as (select to_char(date_trunc('week', fecha), 'YYYY-MM-DD') as week, sum(monto) as amount from exp group by 1),
      cash as (select coalesce((select sum(monto) from income), 0) as gross, coalesce((select sum(monto) from exp), 0) as spent)
      select jsonb_build_object(
        'period', ${range.label}::text,
        'range', jsonb_build_object('from', ${range.from.toISOString()}::text, 'to', ${now.toISOString()}::text, 'timezone', ${timezone}::text),
        'currency', 'MXN',
        'otherCurrencies', ${list(sql`select currency, income, spent from other_money order by currency`)},
        'projects', (select jsonb_build_object(
          'total', count(*) filter (where archived_at is null),
          'active', count(*) filter (where archived_at is null and estado = 'activo'),
          'archived', count(*) filter (where archived_at is not null),
          'completed', count(*) filter (where archived_at is null and estado = 'cerrado'),
          'completionRate', coalesce(100.0 * count(*) filter (where archived_at is null and estado = 'cerrado') / nullif(count(*) filter (where archived_at is null), 0), 0),
          'avgAdvance', coalesce(avg(avance) filter (where archived_at is null and estado = 'activo'), 0),
          'highRisk', count(*) filter (where archived_at is null and estado = 'activo' and riesgo = 'alto'),
          'projectsByStage', ${list(sql`select coalesce(ps.name, 'Sin etapa') as name, count(*) as count from active_p left join ps on ps.id = active_p.stage_id group by 1 order by count desc, name`)},
          'projectsByAssignee', ${list(sql`select coalesce(members.name, 'Sin asignar') as name, count(*) as count from active_p left join members on members.id = active_p.assigned_user_id group by 1 order by count desc, name`)},
          'avgTimeByStage', ${list(sql`
            select coalesce(ps.name, stays.from_stage_name, 'Etapa eliminada') as stage,
              avg(extract(epoch from (stays.created_at - coalesce(previous_at, project_created_at))) / 86400) as "avgDays"
            from stays left join ps on ps.id = coalesce(from_stage_id, previous_stage)
            where stays.created_at between ${from} and ${to}
              and from_stage_id is distinct from to_stage_id and coalesce(from_stage_id, previous_stage) is not null
              and stays.created_at >= coalesce(previous_at, project_created_at)
            group by 1 order by stage`)}
        ) from p),
        'tasks', (select jsonb_build_object(
          'total', count(*), 'completed', count(*) filter (where estado = 'terminado'),
          'pending', count(*) filter (where estado = 'pendiente'), 'notStarted', count(*) filter (where estado = 'no_empezado'),
          'completedThisWeek', count(*) filter (where estado = 'terminado' and updated_at between date_trunc('week', ${to}) and ${to}),
          'pendingDueSoon', count(*) filter (where estado <> 'terminado' and due_date >= ${today} and due_date < ${today} + interval '7 days'),
          'overdue', count(*) filter (where estado <> 'terminado' and due_date < ${today}),
          'unassigned', count(*) filter (where estado <> 'terminado' and assignee_id is null),
          'byPriority', ${list(sql`select case priority when 'alta' then 'Alta' when 'media' then 'Media' when 'baja' then 'Baja' else 'Sin prioridad' end as name, count(*) as count from t where estado <> 'terminado' group by 1 order by count desc, name`)}
        ) from t),
        'quotes', (select jsonb_build_object(
          'total', count(*), 'sent', count(*) filter (where status in ('sent', 'accepted', 'rejected', 'expired')),
          'approved', count(*) filter (where status = 'accepted'),
          'approvalRate', 100.0 * count(*) filter (where status = 'accepted') / nullif(count(*) filter (where status in ('sent', 'accepted', 'rejected', 'expired')), 0),
          'avgTicket', coalesce(avg(total) filter (where status = 'accepted'), 0),
          'pipelineValue', (select coalesce(sum(total), 0) from q_open),
          'avgDiscount', coalesce(avg(discount_amount) filter (where status = 'accepted'), 0),
          'excludedCurrency', (select count(*) from q_cohort where currency <> 'MXN'),
          'byMonth', ${list(sql`select months_local.month, count(q.created_at) filter (where status in ('sent', 'accepted', 'rejected', 'expired')) as sent, count(q.created_at) filter (where status = 'accepted') as approved from months_local left join q on to_char((q.created_at at time zone 'UTC') at time zone ${timezone}, 'YYYY-MM') = months_local.month group by 1 order by month`)},
          'byChannel', ${list(sql`select coalesce(send_channel, 'Sin canal') as name, count(*) as count from q where status in ('sent', 'accepted', 'rejected', 'expired') group by 1 order by count desc, name`)}
        ) from q),
        'offers', (select jsonb_build_object(
          'total', count(*),
          'negotiating', count(*) filter (where status = 'negociacion'),
          'accepted', count(*) filter (where status = 'aceptada'),
          'rejected', count(*) filter (where status = 'rechazada'),
          'currentValue', coalesce(sum(current_amount_cents) filter (where status = 'negociacion' and currency = 'MXN'), 0),
          'excludedCurrency', count(*) filter (where status = 'negociacion' and currency <> 'MXN')
        ) from po),
        'receivables', (select jsonb_build_object(
          'totalPending', coalesce(sum(amount), 0), 'overdueCount', count(*) filter (where due_date < ${today}),
          'overdueAmount', coalesce(sum(amount) filter (where due_date < ${today}), 0),
          'overdueRate', 100.0 * coalesce(sum(amount) filter (where due_date < ${today}), 0) / nullif(sum(amount), 0),
          'aging', ${list(sql`
            select bucket, coalesce(sum(amount), 0) as amount
            from (values ('1-30', 1, 30), ('31-60', 31, 60), ('61-90', 61, 90), ('91+', 91, 2147483647)) b(bucket, lo, hi)
            left join pending on (${today}::date - due_date::date) between lo and hi group by bucket, lo order by lo`)},
          'topDebtors', ${list(sql`select id, concept, amount from pending order by amount desc, id limit 10`)}
        ) from pending),
        'payments', (select jsonb_build_object(
          'grossIncome', coalesce(sum(monto), 0), 'count', count(*), 'avgTicket', coalesce(avg(monto), 0),
          'withReceipt', count(*) filter (where length(trim(comprobante_url)) > 0),
          'withReceiptRate', coalesce(100.0 * count(*) filter (where length(trim(comprobante_url)) > 0) / nullif(count(*), 0), 0),
          'byMethod', ${list(sql`select metodo as name, sum(monto) as amount from income group by 1 order by amount desc, name`)},
          'byMonth', ${list(sql`select months.month, coalesce(amount, 0) as amount from months left join income_month using (month) order by month`)}
        ) from income),
        'expenses', jsonb_build_object(
          'total', cash.spent, 'expenseVsIncome', 100.0 * cash.spent / nullif(cash.gross, 0),
          'byCategory', ${list(sql`select categoria as name, sum(monto) as amount from exp group by 1 order by amount desc, name`)},
          'bySupplier', ${list(sql`select coalesce(nullif(trim(proveedor), ''), 'Sin proveedor') as name, sum(monto) as amount from exp group by 1 order by amount desc, name limit 10`)},
          'byMonth', ${list(sql`select months.month, coalesce(amount, 0) as amount from months left join expense_month using (month) order by month`)}
        ),
        'profitability', jsonb_build_object(
          'netIncome', cash.gross - cash.spent, 'margin', 100.0 * (cash.gross - cash.spent) / nullif(cash.gross, 0),
          'incomeVsExpenses', ${list(sql`select months.month, coalesce(income_month.amount, 0) as income, coalesce(expense_month.amount, 0) as expense from months left join income_month using (month) left join expense_month using (month) order by month`)},
          'weeklyCashFlow', ${list(sql`select weeks.week, coalesce(income_week.amount, 0) as income, coalesce(expense_week.amount, 0) as expense, coalesce(income_week.amount, 0) - coalesce(expense_week.amount, 0) as net from weeks left join income_week using (week) left join expense_week using (week) order by week`)}
        ),
        'inbox', jsonb_build_object(
          'active', (select count(*) from conv),
          'unreadCount', (select coalesce(sum(unread_count), 0) from conversation where ${scope(schema.conversation)} and is_test = false and ${inInbox} ${ownContact(sql`conversation.contact_id`)}),
          'byChannel', ${list(sql`select channel as name, count(*) as count from conv group by 1 order by count desc, name`)}
        ),
        'attention', jsonb_build_object(
          'waitingCount', (select count(*) from waiting_conversations),
          'oldestWaitingMinutes', (select max(extract(epoch from (${localNow} - last_in_at)) / 60) from waiting_conversations),
          'medianFirstReplyMinutes', (select percentile_cont(0.5) within group (order by extract(epoch from (first_out_at - first_in_at)) / 60) from first_responses where first_out_at is not null),
          'repliedWithin15Count', (select within_15_minutes from reply_metrics),
          'matureResponseCount', (select mature_conversations from reply_metrics),
          'incomingByHour', ${list(sql`select hour as name, count from incoming_by_hour order by hour`)},
          'aiReplies', (select ai_replies from reply_share),
          'outboundReplies', (select all_replies from reply_share)
        ),
        'leadFollowup', jsonb_build_object(
          'openLeads', (select open_leads from leads_needing_followup),
          'untouched7Days', (select count from leads_needing_followup)
        ),
        'leadAttentionSales', jsonb_build_object(
          'appointments', (select jsonb_build_object('leads', leads, 'withBooking', with_booking) from lead_booking),
          'lossReasons', ${list(sql`select reason as name, count from loss_reasons`)},
          'avgDaysByStage', ${list(sql`select stage as name, avg(days) as avg_days, count(*)::int as records,
            count(*) filter (where approximate)::int as approximate_records
            from stage_durations group by stage order by stage`)}
        ),
        'pipelineSummary', (select jsonb_build_object('total', total, 'active', active, 'won', won) from pipeline_summary),
        'bucket', ${bucket}::text,
        'stageStream', ${list(sql`select bucket, stage, count from stage_buckets order by bucket, stage`)},
        'stagesNow', ${list(sql`
          select pipeline_stage.name, pipeline_stage.kind,
            (select count(*)::int from lead where lead.stage_id = pipeline_stage.id and ${scope(schema.lead)}
              and lead.archived_at is null ${ownContact(sql`lead.contact_id`)}) as count
          from pipeline_stage where ${scope(schema.pipelineStage)}
          order by (pipeline_stage.pipeline = 'prospectos') desc, pipeline_stage.pipeline, pipeline_stage.position, pipeline_stage.id`)},
        'leadTrend', ${list(sql`select bucket, prospects, appointments, won from lead_trend
          where exists (select 1 from lead_trend where prospects + appointments + won > 0) order by bucket`)},
        'bookingsByStatus', ${list(sql`select status as name, count(*)::int as count from period_bookings group by 1 order by count desc, name`)},
        'byAdvisor', ${list(sql`select id, name, prospects, active, appointments, won from advisor_metrics
          where prospects + active + appointments + won > 0 order by won desc, active desc, name`)},
        'customerSources', ${list(sql`
          select coalesce(nullif(trim(source), ''), 'Sin origen') as name, count(*)::int as count
          from contact where ${scope(schema.contact)} and archived_at is null
            and customer_since is not null and customer_since >= ${localFrom} and customer_since <= ${localNow}
            ${access && !access.admin ? sql`and assigned_user_id = ${access.userId}` : sql``}
          group by 1 order by count desc, name`)},
        'googleBusiness', jsonb_build_object(
          'locations', (select count(*) from google_business_location where ${scope(schema.googleBusinessLocation)} ${managersOnly}),
          'reviews', (select coalesce(sum(review_count), 0) from google_business_location where ${scope(schema.googleBusinessLocation)} ${managersOnly}),
          'averageRating', (select sum(average_rating * review_count) / nullif(sum(review_count) filter (where average_rating is not null), 0) from google_business_location where ${scope(schema.googleBusinessLocation)} ${managersOnly}),
          'newReviews', (select count(*) from google_business_review where ${scope(schema.googleBusinessReview)} ${managersOnly} and create_time between ${from} and ${to}),
          'unansweredReviews', (select count(*) from google_business_review where ${scope(schema.googleBusinessReview)} ${managersOnly} and reply_comment is null)
        ),
        'email', jsonb_build_object(
          'accounts', (select count(*) from email_account where ${scope(schema.emailAccount)} ${managersOnly} and enabled = true),
          'unread', (select count(*) from email_message where ${scope(schema.emailMessage)} ${managersOnly} and direction = 'inbound' and seen = false and archived_at is null),
          'received', (select count(*) from email_message where ${scope(schema.emailMessage)} ${managersOnly} and direction = 'inbound' and created_at between ${from} and ${to}),
          'sent', (select count(*) from email_message where ${scope(schema.emailMessage)} ${managersOnly} and direction = 'outbound' and created_at between ${from} and ${to})
        ),
        'intel', jsonb_build_object(
          'activeTerms', (select count(*) from intel_term where ${scope(schema.intelTerm)} ${managersOnly} and active = true)
        ),
        'contacts', (select jsonb_build_object(
          'total', count(*), 'active', count(*) filter (where id in (select contact_id from active_p)),
           'newThisPeriod', count(*) filter (where customer_since >= ${from}),
           'prospectsNewThisPeriod', (select count(*) from ct where customer_since is null and created_at between ${from} and ${to}),
          'activityRate', 100.0 * count(*) filter (where id in (select contact_id from active_p)) / nullif(count(*), 0),
          'bySource', ${list(sql`select coalesce(source, 'directo') as name, count(*) as count from clients group by 1 order by count desc, name`)}
        ) from clients),
        'gantt', jsonb_build_object(
          'projects', ${list(sql`
            select id, name, avance as progress,
              coalesce(to_char(start_date, 'YYYY-MM-DD'), to_char(created_at, 'YYYY-MM-DD')) as "startDate",
              case when end_date is not null then to_char(end_date, 'YYYY-MM-DD')
                   when estado = 'cerrado' then to_char(updated_at, 'YYYY-MM-DD')
                   else null end as "endDate",
              estado as status, riesgo as risk
            from active_p order by coalesce(start_date, created_at) desc limit 30`)},
          'tasks', ${list(sql`
            select id, title, estado as status, priority,
              to_char(created_at, 'YYYY-MM-DD') as "startDate",
              case when estado = 'terminado' then to_char(updated_at, 'YYYY-MM-DD')
                   when due_date is not null then to_char(due_date, 'YYYY-MM-DD')
                   else null end as "endDate"
            from t where estado <> 'terminado' order by due_date nulls last, created_at limit 50`)}
        ),
        'ads', jsonb_build_object(
          'attributedLeads', (select count(*) from attr),
          'attributedConversations', (select count(*) from attr_conv),
          'convertedFromAds', (select count(*) from closed_leads where contact_id in (select contact_id from attr)),
          'conversions', (select jsonb_build_object(
            'sent', count(*) filter (where status = 'sent'),
            'pending', count(*) filter (where status = 'pending'),
            'failed', count(*) filter (where status = 'error' or error is not null)
          ) from conversion_event where ${scope(schema.conversionEvent)} and created_at between ${from} and ${to}
            ${ownContact(sql`(select conversation.contact_id from conversation where conversation.id = conversion_event.conversation_id)`)})
        ),
        'velocity', jsonb_build_object(
          'closedThisPeriod', (select count(*) from closed_leads),
          'avgDaysToClose', coalesce((select avg(extract(epoch from (closed_at - created_at)) / 86400) from closed_leads where closed_at >= created_at), 0),
          'fastestCloseDays', coalesce((select min(extract(epoch from (closed_at - created_at)) / 86400) from closed_leads where closed_at >= created_at), 0),
          'slowestCloseDays', coalesce((select max(extract(epoch from (closed_at - created_at)) / 86400) from closed_leads where closed_at >= created_at), 0)
        ),
        'margin', jsonb_build_object(
          'serviceCostTotal', (select coalesce(sum(cost_cents), 0) from svc),
          'contribution', cash.gross - (select coalesce(sum(cost_cents), 0) from svc),
          'contributionPct', 100.0 * (cash.gross - (select coalesce(sum(cost_cents), 0) from svc)) / nullif(cash.gross, 0),
          'byService', ${list(sql`select coalesce(nullif(trim(service), ''), 'Sin servicio') as name, sum(cost_cents) as amount from svc group by 1 order by amount desc, name`)}
        ),
        'funnels', jsonb_build_object(
          'commercial', jsonb_build_array(
            jsonb_build_object('stage', 'Nuevos prospectos', 'value', (select n from new_prospects)),
            jsonb_build_object('stage', 'Leads activos', 'value', (select n from active_pipeline_leads)),
            jsonb_build_object('stage', 'Cotización enviada', 'value', (select count(*) from q where status in ('sent', 'accepted', 'rejected', 'expired'))),
            jsonb_build_object('stage', 'Cotización aprobada', 'value', (select count(*) from q where status = 'accepted')),
            jsonb_build_object('stage', 'Cliente activo', 'value', (select count(*) from clients))
          ),
          'channel', jsonb_build_array(
            jsonb_build_object('stage', 'Mensajes entrantes', 'value', (select count(*) from msg_in)),
            jsonb_build_object('stage', 'Conversaciones activas', 'value', (select count(*) from conv)),
            jsonb_build_object('stage', 'Clientes con proyecto', 'value', (select count(*) from active_p where contact_id is not null)),
            jsonb_build_object('stage', 'Cierre exitoso', 'value', (select count(*) from closed_leads))
          ),
          'byChannel', ${list(sql`select channel as name, count(*) as count from msg_in group by 1 order by count desc, name`)}
        ),
        'health', jsonb_build_object(
          'errors24h', jsonb_build_object(
            'automations', (select n from auto_err),
            'webhooks', (select n from ob_fail),
            'capi', (select n from capi_fail),
            'messages', (select n from msg_fail),
            'total', (select n from auto_err) + (select n from ob_fail) + (select n from capi_fail) + (select n from msg_fail)
          )
        )
      ) as data from cash
    `);
    if (!row) throw new Error("Dashboard aggregation returned no result");
    const raw = row.data as DashboardData;
    const data: DashboardData = {
      ...raw,
      attention: {
        ...raw.attention,
        repliedWithin15Rate: percentageOrNull(raw.attention.repliedWithin15Count, raw.attention.matureResponseCount),
        aiReplyRate: percentageOrNull(raw.attention.aiReplies, raw.attention.outboundReplies),
      },
      leadAttentionSales: {
        ...raw.leadAttentionSales,
        appointments: {
          ...raw.leadAttentionSales.appointments,
          rate: percentageOrNull(raw.leadAttentionSales.appointments.withBooking, raw.leadAttentionSales.appointments.leads),
        },
      },
    };
    return data;
}
