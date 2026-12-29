import { sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { DEFAULT_REPORT, FIGURES, isMoney, type DayRow, type FigureKey, localNow, originMetrics, periodRange, previousRange, reportConfigSchema, reportDue, reportEmail, type Period, type Range, type Report, type ReportConfig } from "@/lib/reports";
import { getBranding } from "@/server/branding";
import { getBusinessSettings } from "@/server/business-settings";
import { createSmtpTransport } from "@/server/email/mail-host";
import { getEmailAccountCredentials, listEmailAccounts } from "@/server/email/service";
import { readOrganizationMetadata, updateOrganizationMetadata } from "@/server/organization-metadata";
import { isSuspended } from "@/server/saas/access";

const KEY = "scheduledReport";
const LAST = "scheduledReportLast";

export async function reportConfig(organizationId: string): Promise<ReportConfig> {
  const parsed = reportConfigSchema.safeParse((await readOrganizationMetadata(organizationId))?.[KEY]);
  return parsed.success ? parsed.data : DEFAULT_REPORT;
}
export async function saveReportConfig(organizationId: string, config: ReportConfig): Promise<"account" | null> {
  if (config.accountId && !(await listEmailAccounts(organizationId)).some((account) => account.id === config.accountId)) return "account";
  await updateOrganizationMetadata(organizationId, (metadata) => { metadata[KEY] = config; });
  return null;
}

type Totals = Record<"prospects" | "won" | "lost" | "sent" | "accepted" | "accepted_cents" | "income" | "spent" | "bookings" | "properties" | "offers" | "views" | "whatsapp" | "chats" | "messages_in" | "messages_out" | "productions" | "pieces", number>;

export async function buildReport(organizationId: string, period: Period, now = new Date()): Promise<Report> {
  const [{ timezone }, { currency }] = await Promise.all([getBusinessSettings(organizationId), getBranding(organizationId)]);
  const range = periodRange(period, localNow(now, timezone).day);
  const previous = previousRange(period, range);
  const db = getDb();
  // Los días son los del negocio: un pago de la noche del 31 es de ese mes.
  const inside = (column: string, { from, to }: Range) => sql`(${sql.raw(column)} at time zone 'UTC' at time zone ${timezone})::date between ${from}::date and ${to}::date`;
  const totals = async (r: Range) => ((await db.execute(sql`select
      (select count(*) from lead_stage_event e where e.organization_id = ${organizationId} and e.from_stage_id is null and ${inside("e.occurred_at", r)})::float as prospects,
      (select count(*) from contact c where c.organization_id = ${organizationId} and c.archived_at is null and ${inside("c.closed_at", r)})::float as won,
      (select count(distinct e.lead_id) from lead_stage_event e where e.organization_id = ${organizationId} and e.to_stage_kind = 'lost' and ${inside("e.occurred_at", r)})::float as lost,
      (select count(*) from quote q where q.organization_id = ${organizationId} and q.status <> 'draft' and ${inside("q.created_at", r)})::float as sent,
      (select count(*) from quote q where q.organization_id = ${organizationId} and q.status = 'accepted' and ${inside("q.updated_at", r)})::float as accepted,
      (select coalesce(sum(q.total), 0) from quote q where q.organization_id = ${organizationId} and q.status = 'accepted' and q.currency = ${currency} and ${inside("q.updated_at", r)})::float as accepted_cents,
      (select coalesce(sum(p.monto), 0) from payment p where p.organization_id = ${organizationId} and p.supplier_id is null and p.currency = ${currency} and ${inside("p.fecha", r)})::float as income,
      (select coalesce(sum(x.monto), 0) from expense x where x.organization_id = ${organizationId} and x.currency = ${currency} and ${inside("x.fecha", r)})::float as spent,
      (select count(*) from booking b where b.organization_id = ${organizationId} and b.is_test = false and b.kind <> 'block' and b.status = 'realizada' and ${inside("b.scheduled_at", r)})::float as bookings,
      (select count(*) from catalog_product g where g.organization_id = ${organizationId} and ${inside("g.created_at", r)})::float as properties,
      (select count(*) from property_offer o join contact oc on oc.id = o.contact_id and oc.organization_id = o.organization_id join catalog_product op on op.id = o.property_id and op.organization_id = o.organization_id where o.organization_id = ${organizationId} and ${inside("o.created_at", r)})::float as offers,
      (select coalesce(sum(v.views), 0) from landing_stat v where v.organization_id = ${organizationId} and v.day between ${r.from}::date and ${r.to}::date)::float as views,
      (select coalesce(sum(v.whatsapp_clicks), 0) from landing_stat v where v.organization_id = ${organizationId} and v.day between ${r.from}::date and ${r.to}::date)::float as whatsapp,
      (select count(*) from conversation c where c.organization_id = ${organizationId} and c.is_test = false and ${inside("c.created_at", r)})::float as chats,
      (select count(*) from message m join conversation c on c.id = m.conversation_id and c.is_test = false where m.organization_id = ${organizationId} and m.direction = 'in' and ${inside("m.created_at", r)})::float as messages_in,
      (select count(*) from message m join conversation c on c.id = m.conversation_id and c.is_test = false where m.organization_id = ${organizationId} and m.direction = 'out' and m.status <> 'failed' and ${inside("m.created_at", r)})::float as messages_out,
      (select count(*) from modulo_insumos_production w where w.organization_id = ${organizationId} and w.archived_at is null and ${inside("w.created_at", r)})::float as productions,
      (select coalesce(sum(w.pieces), 0) from modulo_insumos_production w where w.organization_id = ${organizationId} and w.archived_at is null and ${inside("w.created_at", r)})::float as pieces`)) as unknown as Totals[])[0]!;
  const day = (column: string) => sql`(${sql.raw(column)} at time zone 'UTC' at time zone ${timezone})::date`;
  /** Una suma por día de cada tabla; los días sin nada quedan en cero. */
  const daily = db.execute(sql`with v as (
      select ${day("p.fecha")} as day, 'income' as k, p.monto::float as n from payment p where p.organization_id = ${organizationId} and p.supplier_id is null and ${inside("p.fecha", range)}
      union all select ${day("x.fecha")}, 'spent', x.monto from expense x where x.organization_id = ${organizationId} and ${inside("x.fecha", range)}
      union all select ${day("e.occurred_at")}, 'prospects', 1 from lead_stage_event e where e.organization_id = ${organizationId} and e.from_stage_id is null and ${inside("e.occurred_at", range)}
      union all select ${day("q.created_at")}, 'sent', 1 from quote q where q.organization_id = ${organizationId} and q.status <> 'draft' and ${inside("q.created_at", range)}
      union all select s.day, 'views', s.views from landing_stat s where s.organization_id = ${organizationId} and s.day between ${range.from}::date and ${range.to}::date
      union all select ${day("m.created_at")}, case when m.direction = 'in' then 'messages_in' else 'messages_out' end, 1 from message m join conversation c on c.id = m.conversation_id and c.is_test = false
        where m.organization_id = ${organizationId} and m.status <> 'failed' and ${inside("m.created_at", range)}
      union all select ${day("w.created_at")}, 'pieces', w.pieces from modulo_insumos_production w where w.organization_id = ${organizationId} and w.archived_at is null and ${inside("w.created_at", range)}
    ) select g::date::text as day, v.k, coalesce(sum(v.n), 0)::float as n from generate_series(${range.from}::date, ${range.to}::date, interval '1 day') g left join v on v.day = g::date group by 1, 2 order by 1`);
  const [current, before, dailyRows, origins, advisors] = await Promise.all([
    totals(range), totals(previous), daily,
    // El origen es el primer contacto que quedó registrado; lo cobrado es lo que pagaron en el periodo, sin importar cuándo llegaron.
    db.execute(sql`with first_touch as (
        select distinct on (a.contact_id) a.contact_id, coalesce(nullif(a.campaign_name, ''), nullif(a.utm_campaign, ''), nullif(a.source, '')) as name
        from attribution_event a where a.organization_id = ${organizationId} and a.contact_id is not null order by a.contact_id, a.occurred_at
      ), origin as (
        select c.id, coalesce(f.name, nullif(c.source, ''), 'Sin origen registrado') as name from contact c left join first_touch f on f.contact_id = c.id where c.organization_id = ${organizationId}
      ), arrived as (
        select o.name, count(distinct e.contact_id) as prospects from lead_stage_event e join origin o on o.id = e.contact_id
        where e.organization_id = ${organizationId} and e.from_stage_id is null and ${inside("e.occurred_at", range)} group by 1
      ), paid as (
        select o.name, count(distinct p.contact_id) as clients, sum(p.monto) as income from payment p join origin o on o.id = p.contact_id
        where p.organization_id = ${organizationId} and p.currency = ${currency} and ${inside("p.fecha", range)} group by 1
      ), spend as (
        select coalesce(i.campaign_name, i.campaign_external_id) as name, sum(i.spend_cents) as spend from campaign_insight i
        where i.organization_id = ${organizationId} and i.currency = ${currency} and i.date_start::date between ${range.from}::date and ${range.to}::date group by 1
      )
      select coalesce(a.name, p.name, s.name) as name, coalesce(max(a.prospects), 0)::float as prospects, coalesce(max(p.clients), 0)::float as clients, coalesce(max(p.income), 0)::float as income, max(s.spend)::float as spend
      from arrived a full join paid p on p.name = a.name full join spend s on lower(s.name) = lower(coalesce(a.name, p.name)) group by 1 order by 4 desc, 2 desc, 1 limit 30`),
    // El ingreso de una negociación cerrada no trae cliente: cuenta para el responsable de su expediente.
    db.execute(sql`with mine as (select c.id, c.assigned_user_id as user_id from contact c where c.organization_id = ${organizationId} and c.assigned_user_id is not null)
      select u.name,
        (select count(*) from lead_stage_event e join mine on mine.id = e.contact_id and mine.user_id = u.id where e.organization_id = ${organizationId} and e.from_stage_id is null and ${inside("e.occurred_at", range)})::float as prospects,
        (select count(*) from contact c where c.organization_id = ${organizationId} and c.assigned_user_id = u.id and c.archived_at is null and ${inside("c.closed_at", range)})::float as won,
        (select coalesce(sum(p.monto), 0) from payment p left join mine on mine.id = p.contact_id left join expediente x on x.id = p.expediente_id and x.organization_id = p.organization_id
          where p.organization_id = ${organizationId} and p.currency = ${currency} and ${inside("p.fecha", range)} and coalesce(mine.user_id, x.assigned_user_id) = u.id)::float as income
      from member m join "user" u on u.id = m.user_id where m.organization_id = ${organizationId} order by 4 desc, 3 desc, 1`),
  ]);
  const days = new Map<string, DayRow>();
  for (const row of dailyRows as unknown as { day: string; k: string | null; n: number }[]) {
    const entry = days.get(row.day) ?? { day: row.day, income: 0, spent: 0, prospects: 0, sent: 0, views: 0, messages_in: 0, messages_out: 0, pieces: 0 };
    if (row.k) (entry as unknown as Record<string, number>)[row.k] = row.n;
    days.set(row.day, entry);
  }
  const pick = (totals: Totals, key: FigureKey) => key === "net" ? totals.income - totals.spent : totals[key];
  return {
    period, range, previous, currency, days: [...days.values()],
    figures: (Object.keys(FIGURES) as FigureKey[]).map((key) => ({ key, label: FIGURES[key][1], value: pick(current, key), before: pick(before, key), money: isMoney(key) })),
    origins: (origins as unknown as { name: string; prospects: number; clients: number; income: number; spend: number | null }[]).map((row) => {
      const base = { name: row.name, prospects: row.prospects, clients: row.clients, incomeCents: row.income, spendCents: row.spend };
      return { ...base, ...originMetrics(base) };
    }),
    advisors: (advisors as unknown as { name: string; prospects: number; won: number; income: number }[]).map(({ income, ...row }) => ({ ...row, incomeCents: income })).filter((row) => row.prospects || row.won || row.incomeCents),
  };
}

/** Un correo por persona. Devuelve a quiénes no se pudo. */
export async function sendReport(organizationId: string, config: ReportConfig, period: Period, now = new Date()): Promise<{ sent: number; failed: string | null }> {
  const account = config.accountId ? await getEmailAccountCredentials(organizationId, config.accountId) : null;
  if (!account) return { sent: 0, failed: "La cuenta de correo no existe o está apagada." };
  const [report, { name }] = await Promise.all([buildReport(organizationId, period, now), getBranding(organizationId)]);
  const mail = reportEmail(report, name, new URL(`/dashboard/reporte?periodo=${period}`, getEnv().APP_BASE_URL).toString(), config.layout);
  let sent = 0;
  let failed: string | null = null;
  try {
    const transport = await createSmtpTransport(account);
    const from = { name: (account.fromName || (account.label !== account.emailAddress ? account.label : "") || name).replace(/[\u0000-\u001f\u007f]+/g, " "), address: account.emailAddress };
    for (const to of config.recipients) {
      try { await transport.sendMail({ from, to, headers: { "Auto-Submitted": "auto-generated" }, ...mail }); sent++; } catch (error) { failed ??= error instanceof Error ? error.message.slice(0, 200) : "Error al enviar"; }
    }
  } catch (error) { failed = error instanceof Error ? error.message.slice(0, 200) : "Error al enviar"; }
  return { sent, failed };
}

/** Marca el periodo antes de enviar: si el servidor muere a la mitad, falta un reporte; nunca llega dos veces. */
async function claim(organizationId: string, key: string): Promise<boolean> {
  return updateOrganizationMetadata(organizationId, (metadata) => {
    if (metadata[LAST] === key) return false;
    metadata[LAST] = key;
    return true;
  });
}

export async function reportsOnce(now = new Date()): Promise<number> {
  const organizations = await getDb().select({ id: schema.organization.id }).from(schema.organization);
  let count = 0;
  for (const { id } of organizations) {
    try {
      const config = await reportConfig(id);
      if (!config.active || await isSuspended(id)) continue;
      const last = (await readOrganizationMetadata(id))?.[LAST];
      const due = reportDue(config, now, (await getBusinessSettings(id)).timezone, typeof last === "string" ? last : null);
      if (!due || !(await claim(id, due.key))) continue;
      const { failed } = await sendReport(id, config, due.period, now);
      if (failed) console.error("[reportes] envío con problemas:", failed);
      count++;
    } catch (error) {
      console.error("[reportes]", error instanceof Error ? error.message : error);
    }
  }
  return count;
}

const state = globalThis as typeof globalThis & { __reportsTimer?: ReturnType<typeof setInterval> };
export function startReportsWorker(): Promise<void> {
  if (!state.__reportsTimer) {
    state.__reportsTimer = setInterval(() => void reportsOnce().catch(() => undefined), 5 * 60_000);
    state.__reportsTimer.unref?.();
  }
  return Promise.resolve();
}
