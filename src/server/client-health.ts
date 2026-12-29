import { and, asc, eq, gte, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { bandOf, DEFAULT_HEALTH, factorScores, healthAdvice, healthConfigSchema, healthScore, type Band, type HealthConfig, type HealthFactor } from "@/lib/client-health";
import { readOrganizationMetadata, updateOrganizationMetadata } from "@/server/organization-metadata";
import { recordEvent } from "@/server/notifications/events";

const KEY = "clientHealth";
export async function getHealthConfig(organizationId: string): Promise<HealthConfig> {
  const parsed = healthConfigSchema.safeParse((await readOrganizationMetadata(organizationId))?.[KEY]);
  return parsed.success ? parsed.data : DEFAULT_HEALTH;
}
export async function saveHealthConfig(organizationId: string, config: HealthConfig): Promise<void> {
  await updateOrganizationMetadata(organizationId, (metadata) => { metadata[KEY] = config; });
}

type Row = { id: string; name: string; reply_minutes: number | null; quiet_days: number; active_days: number; age_days: number; done: number; missed: number; client_quiet_days: number | null };
export type ClientHealth = { id: string; name: string; score: number | null; band: Band | null; factors: Record<HealthFactor, number | null>; advice: string | null; quietDays: number | null; before: number | null; recovered: boolean };

/** Desde este día se califica con respuesta y actividad; lo guardado antes medía otra cosa y no se compara. */
const SINCE = "2026-12-30";
const now = sql`(now() at time zone 'UTC')`;

/** Todo sale de lo registrado en el CRM; un dato que falta llega como null. */
export async function computeHealth(organizationId: string, filter: { advisorId?: string | null; contactId?: string } = {}, config?: HealthConfig): Promise<ClientHealth[]> {
  const settings = config ?? await getHealthConfig(organizationId);
  const db = getDb();
  const rows = (await db.execute(sql`
    with c as (
      select id, name, created_at from contact
      where organization_id = ${organizationId} and archived_at is null and is_draft = false
        ${filter.contactId ? sql`and id = ${filter.contactId}` : sql`and customer_since is not null`}
        ${filter.advisorId ? sql`and assigned_user_id = ${filter.advisorId}` : sql``}
      order by id limit 5000
    ), msg as materialized (
      select v.contact_id, m.direction, m.created_at,
        lag(m.direction) over (partition by m.conversation_id order by m.created_at, m.id) as before,
        min(m.created_at) filter (where m.direction = 'out' and m.status <> 'failed') over (partition by m.conversation_id order by m.created_at, m.id rows between 1 following and unbounded following) as answered_at
      from message m join conversation v on v.id = m.conversation_id and v.organization_id = ${organizationId} and v.is_test = false
      where m.organization_id = ${organizationId} and v.contact_id in (select id from c)
    ), reply as (
      -- Cada vez que el cliente escribe empieza una espera; si nadie ha contestado, sigue corriendo.
      select contact_id, percentile_cont(0.5) within group (order by extract(epoch from coalesce(answered_at, ${now}) - created_at) / 60) as minutes
      from msg where direction = 'in' and before is distinct from 'in' and created_at > ${now} - interval '90 days' group by 1
    ), book as (
      select contact_id, count(*) filter (where status = 'realizada') as done, count(*) filter (where status in ('cancelada', 'no_show')) as missed
      from booking where organization_id = ${organizationId} and is_test = false and contact_id in (select id from c) and scheduled_at between ${now} - interval '180 days' and ${now} group by 1
    ), job as (
      select contact_id, count(*) filter (where estado = 'terminado') as done, count(*) filter (where estado <> 'terminado' and due_date < ${now} - interval '1 day') as missed
      from project_task where organization_id = ${organizationId} and archived_at is null and contact_id in (select id from c) and coalesce(due_date, created_at) > ${now} - interval '180 days' group by 1
    ), moves as (
      select id as contact_id, created_at as at from c
      union all select contact_id, created_at from msg
      union all select contact_id, created_at from contact_note where organization_id = ${organizationId} and contact_id in (select id from c)
      union all select contact_id, case when status = 'realizada' then least(scheduled_at, ${now}) else created_at end from booking where organization_id = ${organizationId} and is_test = false and contact_id in (select id from c)
      union all select contact_id, case when estado = 'terminado' then updated_at else created_at end from project_task where organization_id = ${organizationId} and contact_id in (select id from c)
      union all select contact_id, created_at from quote where organization_id = ${organizationId} and contact_id in (select id from c)
      union all select contact_id, fecha from payment where organization_id = ${organizationId} and contact_id in (select id from c)
      union all select contact_id, occurred_at from lead_stage_event where organization_id = ${organizationId} and actor_user_id is not null and contact_id in (select id from c)
    ), moved as (
      select contact_id, max(at) as last, count(distinct at::date) filter (where at > ${now} - interval '90 days') as days from moves where at <= ${now} group by 1
    ), wrote as (
      select contact_id, max(created_at) as last from msg where direction = 'in' group by 1
    )
    select c.id, c.name, reply.minutes::float as reply_minutes,
      greatest(0, coalesce(extract(day from ${now} - moved.last), 0))::int as quiet_days, coalesce(moved.days, 0)::int as active_days,
      greatest(0, extract(day from ${now} - c.created_at))::int as age_days,
      (coalesce(book.done, 0) + coalesce(job.done, 0))::int as done, (coalesce(book.missed, 0) + coalesce(job.missed, 0))::int as missed,
      extract(day from ${now} - wrote.last)::int as client_quiet_days
    from c left join reply on reply.contact_id = c.id left join moved on moved.contact_id = c.id left join wrote on wrote.contact_id = c.id
      left join book on book.contact_id = c.id left join job on job.contact_id = c.id`)) as unknown as Row[];
  const h = schema.contactHealth;
  const past = await db.select({ contactId: h.contactId, day: h.day, score: h.score }).from(h)
    .where(scoped(h.organizationId, organizationId, and(gte(h.day, since(90)), filter.contactId ? eq(h.contactId, filter.contactId) : undefined))).orderBy(asc(h.day));
  const history = new Map<string, { day: string; score: number }[]>();
  for (const item of past) history.set(item.contactId, [...(history.get(item.contactId) ?? []), item]);
  const month = daysAgo(30);
  return rows.map((row) => {
    const factors = factorScores({ replyMinutes: row.reply_minutes, quietDays: row.quiet_days, activeDays: row.active_days, ageDays: row.age_days, done: row.done, missed: row.missed, clientQuietDays: row.client_quiet_days });
    const score = healthScore(factors, settings);
    const own = history.get(row.id) ?? [];
    return {
      id: row.id, name: row.name, score, band: score === null ? null : bandOf(score, settings), factors, advice: score === null ? null : healthAdvice(factors, settings), quietDays: row.quiet_days,
      before: own.filter((item) => item.day <= month).at(-1)?.score ?? null,
      recovered: score !== null && score >= settings.stable && own.some((item) => item.score < settings.watch),
    };
  }).sort((a, b) => (a.score ?? 101) - (b.score ?? 101) || a.name.localeCompare(b.name, "es"));
}

const since = (days: number) => (daysAgo(days) > SINCE ? daysAgo(days) : SINCE);
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

export async function healthHistory(organizationId: string, contactId: string) {
  const h = schema.contactHealth;
  return getDb().select({ day: h.day, score: h.score }).from(h).where(scoped(h.organizationId, organizationId, and(eq(h.contactId, contactId), gte(h.day, since(180))))).orderBy(asc(h.day));
}

/** Guarda la calificación del día y avisa solo de quien acaba de caer en riesgo. */
export async function snapshotHealth(organizationId: string): Promise<number> {
  const h = schema.contactHealth;
  const db = getDb();
  const config = await getHealthConfig(organizationId);
  const today = daysAgo(0);
  const clients = (await computeHealth(organizationId, {}, config)).filter((item) => item.score !== null);
  const last = new Map((await db.selectDistinctOn([h.contactId], { contactId: h.contactId, score: h.score }).from(h).where(scoped(h.organizationId, organizationId, gte(h.day, SINCE))).orderBy(h.contactId, sql`${h.day} desc`)).map((row) => [row.contactId, row.score]));
  for (let at = 0; at < clients.length; at += 500) {
    await db.insert(h).values(clients.slice(at, at + 500).map((item) => ({ contactId: item.id, organizationId, day: today, score: item.score! })))
      .onConflictDoUpdate({ target: [h.contactId, h.day], set: { score: sql`excluded.score` } });
  }
  for (const item of clients) {
    const previous = last.get(item.id);
    if (item.band === "riesgo" && previous !== undefined && previous >= config.watch) {
      await recordEvent({ organizationId, type: "contact.at_risk", subject: { type: "contact", id: item.id }, data: { score: item.score! }, actorUserId: null, dedupeKey: `riesgo:${item.id}:${today}` });
    }
  }
  await db.delete(h).where(scoped(h.organizationId, organizationId, sql`${h.day} < ${daysAgo(400)}`));
  return clients.length;
}

const HOUR_MS = 3_600_000;
const state = globalThis as typeof globalThis & { __healthTimer?: ReturnType<typeof setInterval> };
/** Cada hora mira si falta la calificación de hoy: un reinicio no se salta el día. */
export async function healthOnce(): Promise<void> {
  const h = schema.contactHealth;
  const pending = await getDb().select({ id: schema.organization.id }).from(schema.organization)
    .where(sql`not exists (select 1 from ${h} where ${h.organizationId} = ${schema.organization.id} and ${h.day} = ${daysAgo(0)})`);
  for (const { id } of pending) await snapshotHealth(id).catch((error) => console.error("[salud]", error instanceof Error ? error.message : error));
}
export function startHealthWorker(): Promise<void> {
  if (!state.__healthTimer) {
    const run = () => void healthOnce().catch(() => undefined);
    setTimeout(run, 60_000).unref?.();
    state.__healthTimer = setInterval(run, HOUR_MS);
    state.__healthTimer.unref?.();
  }
  return Promise.resolve();
}
