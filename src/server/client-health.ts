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

type Row = { id: string; name: string; contact_days: number | null; purchase_days: number | null; done: number; missed: number; satisfaction: number | null; quiet_days: number | null };
export type ClientHealth = { id: string; name: string; score: number | null; band: Band | null; factors: Record<HealthFactor, number | null>; advice: string | null; quietDays: number | null; before: number | null; recovered: boolean };

/** Todo sale de lo registrado en el CRM; un dato que falta llega como null. */
export async function computeHealth(organizationId: string, filter: { advisorId?: string | null; contactId?: string } = {}, config?: HealthConfig): Promise<ClientHealth[]> {
  const settings = config ?? await getHealthConfig(organizationId);
  const db = getDb();
  const rows = (await db.execute(sql`
    with c as (
      select id, name from contact
      where organization_id = ${organizationId} and archived_at is null and is_draft = false
        ${filter.contactId ? sql`and id = ${filter.contactId}` : sql`and contact_type in ('cliente', 'renta')`}
        ${filter.advisorId ? sql`and assigned_user_id = ${filter.advisorId}` : sql``}
      order by id limit 5000
    ), msg as (
      select v.contact_id, max(m.created_at) as last, count(distinct m.created_at::date) filter (where m.created_at > (now() at time zone 'UTC') - interval '90 days') as days
      from message m join conversation v on v.id = m.conversation_id and v.organization_id = ${organizationId} and v.is_test = false
      where m.organization_id = ${organizationId} and v.contact_id in (select id from c) group by 1
    ), buy as (
      select contact_id, max(at) as last from (
        select contact_id, fecha as at from payment where organization_id = ${organizationId}
        union all select contact_id, updated_at from quote where organization_id = ${organizationId} and status = 'accepted'
      ) x where contact_id in (select id from c) group by 1
    ), book as (
      select contact_id, max(scheduled_at) filter (where status = 'realizada') as last,
        count(*) filter (where status = 'realizada' and scheduled_at > (now() at time zone 'UTC') - interval '180 days') as done,
        count(*) filter (where status in ('cancelada', 'no_show') and scheduled_at > (now() at time zone 'UTC') - interval '180 days') as missed
      from booking where organization_id = ${organizationId} and is_test = false and contact_id in (select id from c) group by 1
    ), job as (
      select contact_id, count(*) filter (where estado = 'terminado') as done, count(*) filter (where estado <> 'terminado' and due_date < (now() at time zone 'UTC') - interval '1 day') as missed
      from project_task where organization_id = ${organizationId} and contact_id in (select id from c) and coalesce(due_date, created_at) > (now() at time zone 'UTC') - interval '180 days' group by 1
    ), poll as (
      select contact_id, avg((quality + timing + attention + communication + overall) / 5.0) as score from project_survey where organization_id = ${organizationId} and contact_id in (select id from c) group by 1
    )
    select c.id, c.name, msg.days::int as contact_days,
      extract(day from (now() at time zone 'UTC') - buy.last)::int as purchase_days,
      (coalesce(book.done, 0) + coalesce(job.done, 0))::int as done, (coalesce(book.missed, 0) + coalesce(job.missed, 0))::int as missed,
      poll.score::float as satisfaction,
      extract(day from (now() at time zone 'UTC') - greatest(msg.last, buy.last, book.last))::int as quiet_days
    from c left join msg on msg.contact_id = c.id left join buy on buy.contact_id = c.id left join book on book.contact_id = c.id left join job on job.contact_id = c.id left join poll on poll.contact_id = c.id`)) as unknown as Row[];
  const h = schema.contactHealth;
  const past = await db.select({ contactId: h.contactId, day: h.day, score: h.score }).from(h)
    .where(scoped(h.organizationId, organizationId, and(gte(h.day, daysAgo(90)), filter.contactId ? eq(h.contactId, filter.contactId) : undefined))).orderBy(asc(h.day));
  const history = new Map<string, { day: string; score: number }[]>();
  for (const item of past) history.set(item.contactId, [...(history.get(item.contactId) ?? []), item]);
  const month = daysAgo(30);
  return rows.map((row) => {
    const factors = factorScores({ contactDays: row.contact_days, purchaseDays: row.purchase_days, done: row.done, missed: row.missed, satisfaction: row.satisfaction, quietDays: row.quiet_days });
    const score = healthScore(factors, settings);
    const own = history.get(row.id) ?? [];
    return {
      id: row.id, name: row.name, score, band: score === null ? null : bandOf(score, settings), factors, advice: score === null ? null : healthAdvice(factors, settings), quietDays: row.quiet_days,
      before: own.filter((item) => item.day <= month).at(-1)?.score ?? null,
      recovered: score !== null && score >= settings.stable && own.some((item) => item.score < settings.watch),
    };
  }).sort((a, b) => (a.score ?? 101) - (b.score ?? 101) || a.name.localeCompare(b.name, "es"));
}

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

export async function healthHistory(organizationId: string, contactId: string) {
  const h = schema.contactHealth;
  return getDb().select({ day: h.day, score: h.score }).from(h).where(scoped(h.organizationId, organizationId, and(eq(h.contactId, contactId), gte(h.day, daysAgo(180))))).orderBy(asc(h.day));
}

/** Guarda la calificación del día y avisa solo de quien acaba de caer en riesgo. */
export async function snapshotHealth(organizationId: string): Promise<number> {
  const h = schema.contactHealth;
  const db = getDb();
  const config = await getHealthConfig(organizationId);
  const today = daysAgo(0);
  const clients = (await computeHealth(organizationId, {}, config)).filter((item) => item.score !== null);
  const last = new Map((await db.selectDistinctOn([h.contactId], { contactId: h.contactId, score: h.score }).from(h).where(scoped(h.organizationId, organizationId)).orderBy(h.contactId, sql`${h.day} desc`)).map((row) => [row.contactId, row.score]));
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
