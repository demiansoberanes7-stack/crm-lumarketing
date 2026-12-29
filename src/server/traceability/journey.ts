import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { attributionOf } from "@/lib/attribution";
import type { JourneyResponse, JourneyStep, JourneyTouch } from "@/lib/trace-journey";
import { campaignFinder, type TraceTouch } from "@/lib/trace-report";

type TouchRow = TraceTouch & { utmSource: string | null; utmMedium: string | null; utmContent: string | null; utmTerm: string | null; adSetExternalId: string | null; formId: string | null; leadId: string | null; landing: string | null; channel: string | null };

/**
 * Todo lo que ha pasado con un contacto, en orden, y de dónde vino. `money`
 * abre cobros y montos de negociaciones; quien llama ya comprobó que el
 * contacto es de esta organización y que esta persona puede verlo.
 */
export async function contactJourney(organizationId: string, contactId: string, money: boolean): Promise<JourneyResponse> {
  const org = organizationId;
  const db = getDb();
  const ms = (column: string) => sql.raw(`(extract(epoch from ${column}) * 1000)::float8`);
  const [same, touches, campaigns, steps, [totals]] = await Promise.all([
    db.execute<{ id: string; name: string }>(sql`
      select c.id, coalesce(nullif(trim(c.name), ''), 'Contacto sin nombre') as name from contact_match m
        join contact c on c.organization_id = ${org} and c.id = case when m.contact_a_id = ${contactId} then m.contact_b_id else m.contact_a_id end
      where m.organization_id = ${org} and m.decision = 'misma_persona' and ${contactId} in (m.contact_a_id, m.contact_b_id)`),
    db.execute<TouchRow>(sql`
      select a.id, ${ms("a.occurred_at")} as at, a.platform, a.source, a.click_id_type as "clickType", a.campaign_external_id as "campaignExternalId", a.campaign_id as "campaignId", a.campaign_name as "campaignName",
        a.utm_campaign as "utmCampaign", a.ad_external_id as "adExternalId", coalesce(cr.name, a.ad_name) as "adName", st.name as "adSetName", a.click_id as "clickId",
        a.utm_source as "utmSource", a.utm_medium as "utmMedium", a.utm_content as "utmContent", a.utm_term as "utmTerm", a.ad_set_external_id as "adSetExternalId", a.form_external_id as "formId", a.lead_external_id as "leadId", a.landing_path as landing, h.name as channel
      from attribution_event a left join ad_creative cr on cr.organization_id = ${org} and cr.external_id = a.ad_external_id left join ad_set st on st.id = cr.ad_set_id and st.organization_id = ${org} left join acquisition_channel h on h.id = a.channel_id and h.organization_id = ${org}
      where a.organization_id = ${org} and (a.contact_id = ${contactId} or a.contact_id in (
        select case when m.contact_a_id = ${contactId} then m.contact_b_id else m.contact_a_id end from contact_match m where m.organization_id = ${org} and m.decision = 'misma_persona' and ${contactId} in (m.contact_a_id, m.contact_b_id)))
      order by a.occurred_at, a.id limit 500`),
    db.execute<{ id: string; platform: string; externalId: string | null; name: string }>(sql`select id, platform, external_id as "externalId", name from campaign where organization_id = ${org}`),
    db.execute<Omit<JourneyStep, "at"> & { at: number }>(sql`
      select * from (
        (select c.id, ${ms("c.created_at")} as at, 'llegada' as kind, 'Se creó el contacto' as title, null::text as detail, null::float8 as cents, null::text as currency, null::text as href from contact c where c.organization_id = ${org} and c.id = ${contactId})
        union all (select v.id, ${ms("v.created_at")}, 'conversacion', 'Empezó la conversación', v.channel, null, null, '/inbox?contact=' || ${contactId}::text from conversation v where v.organization_id = ${org} and v.contact_id = ${contactId} and v.is_test = false)
        union all (select e.id, ${ms("e.occurred_at")}, 'etapa', 'Pasó a ' || e.to_stage_name, e.loss_note, null, null, null from lead_stage_event e where e.organization_id = ${org} and e.contact_id = ${contactId} and e.to_stage_id is distinct from e.from_stage_id order by e.occurred_at desc limit 60)
        union all (select b.id, ${ms("b.scheduled_at")}, 'cita', coalesce(nullif(b.title, ''), 'Cita'), replace(b.status, '_', ' '), null, null, '/bookings' from booking b where b.organization_id = ${org} and b.contact_id = ${contactId} and b.is_test = false order by b.scheduled_at desc limit 60)
        union all (select q.id, ${ms("q.created_at")}, 'cotizacion', 'Cotización ' || q.quote_number, null, q.total::float8, q.currency, '/quotes?q=' || q.quote_number from quote q where q.organization_id = ${org} and q.contact_id = ${contactId} and q.archived_at is null)
        union all (select q.id || ':venta', ${ms("q.accepted_at")}, 'venta', 'Aceptó la cotización ' || q.quote_number, null, q.total::float8, q.currency, '/quotes?q=' || q.quote_number from quote q where q.organization_id = ${org} and q.contact_id = ${contactId} and q.archived_at is null and q.status = 'accepted' and q.accepted_at is not null)
        union all (select x.id, ${ms("x.closed_at")}, 'venta', 'Se cerró la negociación ' || x.title, null, ${money ? sql`y.cents, coalesce(y.currency, 'MXN')` : sql`null::float8, 'MXN'`}, '/expedientes' from expediente x ${money ? sql`left join lateral (select p.currency, sum(p.monto)::float8 as cents from payment p where p.organization_id = ${org} and p.expediente_id = x.id group by 1 order by p.currency = 'MXN' desc, 1 limit 1) y on true` : sql``} where x.organization_id = ${org} and x.contact_id = ${contactId} and x.status = 'cerrado' and x.closed_at is not null)
        union all (select k.id, ${ms("k.closed_at")}, 'venta', 'Cierre' || coalesce(' de ' || y.name, ''), null, k.amount_cents::float8, k.currency, null from closing k left join catalog_product y on y.id = k.product_id and y.organization_id = ${org} where k.organization_id = ${org} and k.contact_id = ${contactId} and k.voided_at is null)
        ${money ? sql`union all (select p.id, ${ms("p.fecha")}, 'cobro', 'Pagó', coalesce(nullif(trim(p.referencia), ''), ch.concept), p.monto::float8, p.currency, '/balance'
          from payment p left join charge ch on ch.id = p.charge_id and ch.organization_id = ${org} left join expediente x on x.id = p.expediente_id and x.organization_id = ${org} left join project pr on pr.id = p.project_id and pr.organization_id = ${org}
          where p.organization_id = ${org} and coalesce(p.contact_id, ch.contact_id, x.contact_id, pr.contact_id) = ${contactId})
        union all (select g.id, ${ms("g.fecha")}, 'gasto', 'Gasto del proyecto ' || pr.name, g.descripcion, g.monto::float8, g.currency, '/projects?projectId=' || pr.id from expense g join project pr on pr.id = g.project_id and pr.organization_id = ${org} where g.organization_id = ${org} and pr.contact_id = ${contactId} order by g.fecha desc limit 60)
        union all (select v.id, ${ms("coalesce(v.sent_at, v.created_at)")}, 'envio', case when v.status = 'sent' then 'Meta recibió la conversión' when v.next_run_at is not null then 'La conversión a Meta se reintentará' else 'La conversión no llegó a Meta' end, v.event_name, null, null, null
          from conversion_event v join conversation t on t.id = v.conversation_id and t.organization_id = ${org} where v.organization_id = ${org} and t.contact_id = ${contactId} and v.status <> 'skipped')` : sql``}
        union all (select pr.id, ${ms("pr.created_at")}, 'proyecto', 'Empezó el proyecto ' || pr.name, 'Avance de ' || pr.avance || '%', null, null, '/projects?projectId=' || pr.id from project pr where pr.organization_id = ${org} and pr.contact_id = ${contactId} and pr.archived_at is null)
        union all (select k.id, ${ms("coalesce(k.resolved_at, k.updated_at)")}, 'tarea', 'Se terminó la tarea ' || k.title, pr.name, null, null, '/projects?projectId=' || pr.id from project_task k join project pr on pr.id = k.project_id and pr.organization_id = ${org} where k.organization_id = ${org} and pr.contact_id = ${contactId} and k.estado = 'terminado' order by k.updated_at desc limit 60)
      ) steps where at is not null order by at desc limit 300`),
    db.execute<{ contracted: number; collected: number | null; projects: number }>(sql`
      select (select coalesce(sum(q.total), 0)::float8 from quote q where q.organization_id = ${org} and q.contact_id = ${contactId} and q.archived_at is null and q.status = 'accepted' and q.currency = 'MXN')
          + ${money ? sql`(select coalesce(sum(y.monto), 0)::float8 from expediente x join payment y on y.expediente_id = x.id and y.organization_id = ${org} and y.currency = 'MXN' where x.organization_id = ${org} and x.contact_id = ${contactId} and x.status = 'cerrado')` : sql`0`} as contracted,
        ${money ? sql`(select coalesce(sum(p.monto), 0)::float8 from payment p left join charge ch on ch.id = p.charge_id and ch.organization_id = ${org} left join expediente x on x.id = p.expediente_id and x.organization_id = ${org} left join project pr on pr.id = p.project_id and pr.organization_id = ${org}
          where p.organization_id = ${org} and p.currency = 'MXN' and coalesce(p.contact_id, ch.contact_id, x.contact_id, pr.contact_id) = ${contactId})` : sql`null::float8`} as collected,
        (select count(*)::int from project pr where pr.organization_id = ${org} and pr.contact_id = ${contactId} and pr.archived_at is null) as projects`),
  ]);
  const find = campaignFinder([...campaigns], []);
  const dated = [...touches].map((touch) => ({ ...touch, occurredAt: new Date(touch.at) }));
  const sale = [...steps].filter((step) => step.kind === "venta").map((step) => step.at).sort((a, b) => b - a)[0];
  const rules = attributionOf(dated, sale === undefined ? null : new Date(sale));
  // Un mismo toque puede ser primero, último y el que cerró: se muestra una vez con todos sus papeles.
  const roles = new Map<string, string[]>();
  for (const [label, touch] of [["Primer contacto", rules.first], ["Último contacto", rules.last], ["Campaña que lo trajo", rules.acquisition], ["Campaña del cierre", sale === undefined ? null : rules.closing]] as const) if (touch) roles.set(touch.id, [...(roles.get(touch.id) ?? []), label]);
  const shown: JourneyTouch[] = dated.filter((touch) => roles.has(touch.id)).map((touch) => {
    const place = find(touch);
    const ids = ([["Campaña", touch.campaignExternalId], ["Conjunto", touch.adSetExternalId], ["Anuncio", touch.adExternalId], ["Formulario", touch.formId], ["Prospecto en la plataforma", touch.leadId], ["Clic", touch.clickId ? `${touch.clickType ?? "clic"} ${touch.clickId}` : null],
      ["utm_source", touch.utmSource], ["utm_medium", touch.utmMedium], ["utm_campaign", touch.utmCampaign], ["utm_content", touch.utmContent], ["utm_term", touch.utmTerm], ["Página de entrada", touch.landing]] as const).flatMap(([label, value]) => (value ? [{ label, value }] : []));
    return { label: roles.get(touch.id)!.map((role, index) => (index ? role.charAt(0).toLowerCase() + role.slice(1) : role)).join(" y "), at: touch.occurredAt.toISOString(), campaign: place.name, ad: touch.adName ?? touch.adExternalId, adSet: touch.adSetName, source: touch.channel ?? touch.source, evidence: place.evidence, ids };
  });
  return {
    touches: shown, touchCount: dated.length, same: [...same],
    steps: [...steps].map((step) => ({ ...step, at: new Date(step.at).toISOString() })),
    totals: { contractedCents: totals?.contracted ?? 0, collectedCents: totals?.collected ?? null, projects: totals?.projects ?? 0 },
  };
}
