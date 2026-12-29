import { reachedUsAsC } from "@/server/prospects";
import { sql, type SQL } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { pairConfidence, syncLine, SYNC_LIMITS, type QualityCheck, type QualityPair, type QualityRecord, type QualityResponse } from "@/lib/trace-quality";
import { notLab } from "@/server/distribution/metrics";

type Rule = Omit<QualityCheck, "count" | "total" | "records"> & {
  /** Filas con problema: `id`, `title`, `detail`, `href`, más reciente primero. */
  bad: SQL;
  /** Cuántas se revisaron. */
  all: SQL;
};
const day = (column: string) => sql.raw(`to_char(${column}, 'DD/MM/YYYY')`);
const pesos = (column: string) => sql.raw(`'$' || to_char(${column} / 100.0, 'FM999,999,999,990.00')`);
/** Los pesos van sin apellido; cualquier otra moneda se dice. */
const other = (column: string) => sql.raw(`case when ${column} = 'MXN' then '' else ' ' || ${column} end`);

function rules(org: string): Rule[] {
  const contacts = sql`from contact c where c.organization_id = ${org} and c.archived_at is null and ${notLab} and ${reachedUsAsC}`;
  const link = sql`'/contacts?contact=' || c.id`;
  const sold = sql`(exists (select 1 from quote q where q.organization_id = ${org} and q.contact_id = c.id and q.status = 'accepted') or c.closed_at is not null)`;
  const known = sql`exists (select 1 from attribution_event a where a.organization_id = ${org} and a.contact_id = c.id and (a.channel_id is not null or a.medium = 'sitio_web' or a.campaign_external_id is not null or a.campaign_id is not null or nullif(a.campaign_name, '') is not null or nullif(a.utm_campaign, '') is not null or a.ad_external_id is not null or a.click_id is not null))`;
  return [
    { id: "ventas-sin-cliente", title: "Ventas sin cliente", severity: "danger", source: "Cotizaciones aceptadas y expedientes cerrados",
      rule: "Cotizaciones aceptadas o negociaciones cerradas que no dicen de qué contacto son. No se pueden ligar a una campaña.",
      bad: sql`select id, title, detail, href from (
        select q.id, 'Cotización ' || q.quote_number as title, ${pesos("q.total")} || ' ' || q.currency as detail, '/quotes?q=' || q.quote_number as href, q.accepted_at as at from quote q where q.organization_id = ${org} and q.archived_at is null and q.status = 'accepted' and q.contact_id is null
        union all select e.id, 'Negociación ' || e.title, 'Cerrada', '/expedientes', e.closed_at from expediente e where e.organization_id = ${org} and e.status = 'cerrado' and e.contact_id is null) x order by at desc nulls last`,
      all: sql`select (select count(*) from quote where organization_id = ${org} and archived_at is null and status = 'accepted') + (select count(*) from expediente where organization_id = ${org} and status = 'cerrado') as n` },
    { id: "ventas-sin-origen", title: "Clientes con venta y sin origen", severity: "warning", source: "Contactos y su registro de llegadas",
      rule: "Contactos con cotización aceptada o marca de cierre que no tienen canal, campaña ni clic registrado.",
      bad: sql`select c.id, coalesce(c.name, 'Sin nombre') as title, 'Entró el ' || ${day("c.created_at")} as detail, ${link} as href ${contacts} and ${sold} and c.acquisition_channel_id is null and not ${known} order by c.created_at desc`,
      all: sql`select count(*) as n ${contacts} and ${sold}` },
    { id: "contactos-sin-origen", title: "Contactos sin origen", severity: "info", source: "Contactos y su registro de llegadas",
      rule: "Contactos activos que no tienen canal, campaña ni clic registrado. Se puede elegir el canal en su ficha.",
      bad: sql`select c.id, coalesce(c.name, 'Sin nombre') as title, 'Entró el ' || ${day("c.created_at")} as detail, ${link} as href ${contacts} and c.acquisition_channel_id is null and not ${known} order by c.created_at desc`,
      all: sql`select count(*) as n ${contacts}` },
    { id: "anuncios-sin-campana", title: "Anuncios sin campaña identificada", severity: "warning", source: "Llegadas desde anuncios",
      rule: "Llegadas que traen el número de un anuncio o de un clic, pero no el de su campaña. Las de Meta se completan solas al conectar Meta Ads.",
      bad: sql`select a.id, coalesce(c.name, 'Sin nombre') as title, coalesce('Anuncio ' || coalesce(a.ad_name, a.ad_external_id), 'Clic de ' || coalesce(a.click_id_type, 'anuncio')) as detail, ${link} as href
        from attribution_event a join contact c on c.id = a.contact_id and c.organization_id = ${org} where a.organization_id = ${org} and (a.ad_external_id is not null or a.click_id is not null) and a.campaign_external_id is null and a.campaign_id is null and nullif(a.campaign_name, '') is null and nullif(a.utm_campaign, '') is null order by a.occurred_at desc`,
      all: sql`select count(*) as n from attribution_event a where a.organization_id = ${org} and (a.ad_external_id is not null or a.click_id is not null)` },
    { id: "cobros-sin-cliente", title: "Cobros sin cliente", severity: "warning", source: "Crédito y Balance",
      rule: "Pagos sin contacto propio, ni en su cuenta por cobrar, su expediente o su proyecto. Cuentan en el total, no en una campaña.",
      bad: sql`select p.id, ${pesos("p.monto")} || ${other("p.currency")} as title, coalesce(nullif(p.referencia, ''), 'Pago') || ', ' || ${day("p.fecha")} as detail, '/balance' as href
        from payment p left join charge ch on ch.id = p.charge_id and ch.organization_id = ${org} left join expediente x on x.id = p.expediente_id and x.organization_id = ${org} left join project pr on pr.id = p.project_id and pr.organization_id = ${org}
        where p.organization_id = ${org} and coalesce(p.contact_id, ch.contact_id, x.contact_id, pr.contact_id) is null order by p.fecha desc`,
      all: sql`select count(*) as n from payment where organization_id = ${org}` },
    { id: "abonos-descuadrados", title: "Cuentas cuyos abonos no cuadran", severity: "danger", source: "Cuentas por cobrar y pagos",
      rule: "Cuentas donde lo marcado como pagado es distinto de la suma de sus pagos.",
      bad: sql`select ch.id, ch.concept as title, 'Dice ' || ${pesos("ch.paid_amount")} || ' y sus pagos suman ' || ${pesos("coalesce(s.total, 0)")} || ${other("ch.currency")} as detail, '/balance' as href
        from charge ch left join (select charge_id, sum(monto) as total from payment where organization_id = ${org} group by 1) s on s.charge_id = ch.id where ch.organization_id = ${org} and ch.paid_amount <> coalesce(s.total, 0) order by ch.created_at desc`,
      all: sql`select count(*) as n from charge where organization_id = ${org}` },
    { id: "venta-repetida", title: "Posible venta contada dos veces", severity: "warning", source: "Cotizaciones y expedientes",
      rule: "Clientes con una cotización aceptada y una negociación cerrada con menos de 30 días entre ellas. Si son la misma venta, cancela una.",
      bad: sql`select distinct on (c.id) c.id, coalesce(c.name, 'Sin nombre') as title, 'Cotización ' || q.quote_number || ' y negociación ' || e.title as detail, ${link} as href
        from quote q join expediente e on e.organization_id = ${org} and e.contact_id = q.contact_id and e.status = 'cerrado' and abs(extract(epoch from e.closed_at - q.accepted_at)) < 2592000 join contact c on c.id = q.contact_id and c.organization_id = ${org}
        where q.organization_id = ${org} and q.archived_at is null and q.status = 'accepted' order by c.id`,
      all: sql`select count(distinct contact_id) as n from quote where organization_id = ${org} and archived_at is null and status = 'accepted'` },
    { id: "cotizacion-sin-oportunidad", title: "Cotizaciones aceptadas sin oportunidad ganada", severity: "warning", source: "Cotizaciones y embudo",
      rule: "Cotizaciones aceptadas con cliente que no están ligadas a una oportunidad, o cuya oportunidad no está en una etapa ganada.",
      bad: sql`select q.id, 'Cotización ' || q.quote_number as title, case when q.lead_id is null then 'Sin oportunidad ligada' else 'Su oportunidad está en ' || coalesce(s.name, 'otra etapa') end as detail, '/quotes?q=' || q.quote_number as href
        from quote q left join lead l on l.id = q.lead_id and l.organization_id = ${org} left join pipeline_stage s on s.id = l.stage_id and s.organization_id = ${org}
        where q.organization_id = ${org} and q.archived_at is null and q.status = 'accepted' and q.contact_id is not null and s.kind is distinct from 'won' order by q.accepted_at desc nulls last`,
      all: sql`select count(*) as n from quote where organization_id = ${org} and archived_at is null and status = 'accepted' and contact_id is not null` },
    { id: "proyectos-sin-venta", title: "Proyectos sin venta", severity: "info", source: "Proyectos, cotizaciones y cobros",
      rule: "Proyectos activos sin cotización aceptada ni un cobro. Su ganancia no se puede calcular.",
      bad: sql`select p.id, p.name as title, case when p.contact_id is null then 'Tampoco tiene cliente' else 'Tiene cliente, falta la venta' end as detail, '/projects?projectId=' || p.id as href
        from project p where p.organization_id = ${org} and p.archived_at is null and not exists (select 1 from project_quote pq join quote q on q.id = pq.quote_id and q.organization_id = ${org} and q.status = 'accepted' where pq.organization_id = ${org} and pq.project_id = p.id) and not exists (select 1 from payment y where y.organization_id = ${org} and y.project_id = p.id) order by p.created_at desc`,
      all: sql`select count(*) as n from project where organization_id = ${org} and archived_at is null` },
    { id: "cotizacion-en-varios-proyectos", title: "Cotizaciones en varios proyectos", severity: "info", source: "Proyectos y cotizaciones",
      rule: "La misma cotización ligada a más de un proyecto. Cada proyecto la muestra completa; los totales la cuentan una vez.",
      bad: sql`select q.id, 'Cotización ' || q.quote_number as title, 'En ' || count(*) || ' proyectos' as detail, '/quotes?q=' || q.quote_number as href from project_quote pq join quote q on q.id = pq.quote_id and q.organization_id = ${org} join project p on p.id = pq.project_id and p.archived_at is null where pq.organization_id = ${org} group by q.id having count(*) > 1`,
      all: sql`select count(distinct quote_id) as n from project_quote where organization_id = ${org}` },
    { id: "gastos-sin-proyecto", title: "Gastos sin proyecto ni expediente", severity: "info", source: "Crédito y Balance",
      rule: "Gastos que no dicen a qué trabajo pertenecen. Los gastos generales del negocio pueden quedar así.",
      bad: sql`select g.id, g.descripcion as title, ${pesos("g.monto")} || ${other("g.currency")} || ', ' || coalesce(nullif(g.categoria, ''), 'sin categoría') as detail, '/balance' as href from expense g where g.organization_id = ${org} and g.project_id is null and g.expediente_id is null order by g.fecha desc`,
      all: sql`select count(*) as n from expense where organization_id = ${org}` },
    { id: "conversiones-fallidas", title: "Conversiones que Meta no recibió", severity: "warning", source: "Reporte de conversiones a Meta",
      rule: "Calificaciones o ventas que se intentaron reportar y fallaron. Las que esperan otro intento se envían solas.",
      bad: sql`select v.id, coalesce(c.name, 'Contacto') as title, case when v.next_run_at is not null then 'Se reintenta sola. ' else 'Sin más intentos. ' end || left(coalesce(v.error, 'Sin detalle'), 160) as detail, ${link} as href
        from conversion_event v join conversation t on t.id = v.conversation_id and t.organization_id = ${org} join contact c on c.id = t.contact_id where v.organization_id = ${org} and v.status in ('error', 'failed', 'pending') order by v.created_at desc`,
      all: sql`select count(*) as n from conversion_event where organization_id = ${org}` },
    { id: "conversiones-repetidas", title: "Conversiones repetidas", severity: "danger", source: "Reporte de conversiones a Meta",
      rule: "El mismo resultado del mismo contacto enviado más de una vez. La base lo impide; aquí se comprueba.",
      bad: sql`select min(v.id) as id, v.event_name as title, count(*) || ' envíos' as detail, null::text as href from conversion_event v where v.organization_id = ${org} and v.status = 'sent' group by v.conversation_id, v.event_name having count(*) > 1`,
      all: sql`select count(*) as n from conversion_event where organization_id = ${org} and status = 'sent'` },
    { id: "eventos-sin-procesar", title: "Eventos sin procesar", severity: "warning", source: "Registro central de eventos",
      rule: "Hechos del CRM con error o que llevan más de 15 minutos esperando.",
      bad: sql`select e.id, e.type as title, coalesce(left(e.last_error, 160), 'En espera desde el ' || ${day("e.created_at")}) as detail, null::text as href from app_event e where e.organization_id = ${org} and (e.status = 'failed' or (e.status = 'pending' and e.run_at < (now() at time zone 'UTC') - interval '15 minutes')) order by e.created_at desc`,
      all: sql`select count(*) as n from app_event where organization_id = ${org}` },
  ];
}

const SAMPLE = 25;

/** Parejas de fichas que parecen la misma persona y nadie ha revisado. El nombre parecido no basta. */
async function duplicatePairs(org: string): Promise<QualityPair[]> {
  const rows = await getDb().execute<{ a_id: string; a_name: string; a_channel: string; a_phone: string | null; b_id: string; b_name: string; b_channel: string; b_phone: string | null; signals: string[] }>(sql`
    with people as (
      select c.id, coalesce(nullif(trim(c.name), ''), 'Sin nombre') as name, c.channel, c.phone,
        case when length(regexp_replace(coalesce(c.phone, ''), '[^0-9]', '', 'g')) >= 10 then right(regexp_replace(c.phone, '[^0-9]', '', 'g'), 10) end as phone_key,
        case when c.ficha ->> 'email' like '%_@_%' then lower(trim(c.ficha ->> 'email')) end as email_key
      from contact c where c.organization_id = ${org} and c.archived_at is null and ${notLab} and ${reachedUsAsC}
    ), pairs as (
      select a.id as a, b.id as b, 'telefono' as signal from people a join people b on a.phone_key = b.phone_key and a.id < b.id
      union select a.id, b.id, 'correo' from people a join people b on a.email_key = b.email_key and a.id < b.id
    )
    select a.id as a_id, a.name as a_name, a.channel as a_channel, a.phone as a_phone, b.id as b_id, b.name as b_name, b.channel as b_channel, b.phone as b_phone, array_agg(p.signal order by p.signal desc) as signals
    from pairs p join people a on a.id = p.a join people b on b.id = p.b
    where not exists (select 1 from contact_match m where m.organization_id = ${org} and m.contact_a_id = p.a and m.contact_b_id = p.b)
    group by 1, 2, 3, 4, 5, 6, 7, 8 order by count(*) desc, a.name limit 100`);
  return [...rows].map((row) => ({
    a: { id: row.a_id, name: row.a_name, channel: row.a_channel, phone: row.a_phone }, b: { id: row.b_id, name: row.b_name, channel: row.b_channel, phone: row.b_phone },
    signals: row.signals, confidence: pairConfidence(row.signals),
  }));
}

export async function dataQuality(organizationId: string): Promise<QualityResponse> {
  const db = getDb();
  // Una por una: son consultas de revisión y no deben quitarle conexiones al trabajo diario.
  const checks: QualityCheck[] = [];
  for (const { bad, all, ...rule } of rules(organizationId)) {
    const [rows, totals] = [
      await db.execute<QualityRecord & { found: number }>(sql`select id, title, detail, href, count(*) over ()::int as found from (${bad}) bad limit ${SAMPLE}`),
      await db.execute<{ n: string }>(all),
    ];
    checks.push({ ...rule, count: rows[0]?.found ?? 0, total: Number(totals[0]?.n ?? 0), records: [...rows].map(({ id, title, detail, href }) => ({ id, title, detail, href })) });
  }
  const states = await db.execute<{ provider: string; last_at: number | null; status: string | null; error: string | null; records: number | null }>(sql`
    select provider, (extract(epoch from last_sync_at) * 1000)::float8 as last_at, last_status as status, last_error as error, records_imported as records from sync_state where organization_id = ${organizationId}`);
  const byProvider = new Map([...states].map((row) => [row.provider, { lastAt: row.last_at, status: row.status, error: row.error, records: row.records }]));
  return { checks, pairs: await duplicatePairs(organizationId), syncs: Object.keys(SYNC_LIMITS).map((id) => syncLine(id, byProvider.get(id))), checkedAt: new Date().toISOString() };
}
