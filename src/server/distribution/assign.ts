import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { chooseAdvisor, DEFAULT_ADVISOR, openMinutes, rulePriority, type Candidate, type Distribution, type LeadProfile } from "@/lib/lead-distribution";
import { getBusinessSettings } from "@/server/business-settings";
import { recordEvent } from "@/server/notifications/events";
import { advisorMetrics, humanActivity, notLab, openProspect } from "./metrics";
import { getDistribution } from "./settings";

export type Origin = keyof Distribution["origins"];
type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

/** Un solo reparto a la vez por negocio: dos prospectos simultáneos no caen en la misma persona. */
const lock = (tx: Tx, organizationId: string) => tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`${organizationId}:lead_distribution`}))`);

function notify(organizationId: string, contactId: string, actorUserId: string | null): void {
  void recordEvent({ organizationId, type: "contact.assigned", subject: { type: "contact", id: contactId }, actorUserId });
}

function profileOf(ficha: unknown): LeadProfile {
  const data = (ficha && typeof ficha === "object" ? ficha : {}) as Record<string, unknown>;
  const text = (key: string) => (typeof data[key] === "string" ? (data[key] as string) : null);
  return { zone: text("zona_interes"), traits: [text("tipo_inmueble"), text("operacion"), text("tipo_credito")] };
}

async function candidates(tx: Tx, organizationId: string, config: Distribution, timezone: string): Promise<Candidate[]> {
  const metrics = await advisorMetrics(organizationId, config.schedule, timezone, tx);
  // Las cifras solo traen a quien sigue en el equipo.
  return [...metrics].map(([userId, own]) => ({ userId, metrics: own, rules: config.advisors[userId] ?? DEFAULT_ADVISOR }));
}

/** Cambia al responsable solo si sigue siendo el que se leyó, y lo deja en el historial. */
async function setAdvisor(tx: Tx, input: { organizationId: string; contactId: string; from: string | null; to: string; reason: string; actorUserId?: string | null }): Promise<boolean> {
  const C = schema.contact;
  const now = new Date();
  const changed = await tx.update(C).set({ assignedUserId: input.to, assignedAt: now, updatedAt: now })
    .where(scoped(C.organizationId, input.organizationId, eq(C.id, input.contactId), input.from ? eq(C.assignedUserId, input.from) : isNull(C.assignedUserId)))
    .returning({ id: C.id });
  if (!changed[0]) return false;
  await tx.insert(schema.contactAssignmentHistory).values({
    id: newId("contactAssignmentHistory"), organizationId: input.organizationId, contactId: input.contactId,
    previousUserId: input.from, assignedUserId: input.to, changedBy: input.actorUserId ?? null, reason: input.reason, changedAt: now,
  });
  return true;
}

/** Lo eligió el cliente o llegó por el enlace de alguien. Si ya tiene responsable, se queda con él. */
export async function assignTo(organizationId: string, contactId: string, userId: string, reason: "public_choice" | "landing_link"): Promise<boolean> {
  const assigned = await getDb().transaction((tx) => setAdvisor(tx, { organizationId, contactId, from: null, to: userId, reason }));
  if (assigned) notify(organizationId, contactId, null);
  return assigned;
}

async function pick(organizationId: string, contactId: string, config: Distribution, timezone: string, actorUserId: string | null): Promise<string | null> {
  const C = schema.contact;
  const chosen = await getDb().transaction(async (tx) => {
    await lock(tx, organizationId);
    const [contact] = await tx.select({ ficha: C.ficha }).from(C)
      .where(scoped(C.organizationId, organizationId, eq(C.id, contactId), isNull(C.assignedUserId), isNull(C.archivedAt),
        sql`not exists (select 1 from conversation t where t.contact_id = ${C.id} and t.is_test = true)`)).limit(1);
    if (!contact) return null;
    const userId = chooseAdvisor(config, await candidates(tx, organizationId, config, timezone), profileOf(contact.ficha));
    return userId && (await setAdvisor(tx, { organizationId, contactId, from: null, to: userId, reason: "auto", actorUserId })) ? userId : null;
  });
  if (chosen) notify(organizationId, contactId, null);
  return chosen;
}

/**
 * Asigna un prospecto recién llegado. Nunca lanza: registrar a la persona
 * importa más que repartirla, y sin asesor sigue a la vista de administración.
 */
export async function distributeContact(organizationId: string, contactId: string, origin: Origin): Promise<string | null> {
  try {
    const config = await getDistribution(organizationId);
    if (!config.enabled || !config.origins[origin]) return null;
    return await pick(organizationId, contactId, config, (await getBusinessSettings(organizationId)).timezone, null);
  } catch (error) {
    console.error(`[reparto] no se pudo asignar ${contactId}:`, error instanceof Error ? error.message : error);
    return null;
  }
}

/** Prioridad según la regla del negocio. Lo que ya decidió una persona no se toca. */
export async function applyRulePriority(organizationId: string, contactId: string, ficha: Record<string, string>): Promise<void> {
  try {
    const value = rulePriority((await getDistribution(organizationId)).priority, ficha.plazo, ficha.forma_pago);
    if (!value) return;
    const L = schema.lead;
    await getDb().update(L).set({ priority: value, priorityUpdatedAt: new Date(), updatedAt: new Date() })
      .where(scoped(L.organizationId, organizationId, eq(L.contactId, contactId), eq(L.isPrimary, true), isNull(L.priority), isNull(L.archivedAt)));
  } catch (error) {
    console.error(`[reparto] no se pudo aplicar la prioridad de ${contactId}:`, error instanceof Error ? error.message : error);
  }
}

/** Prospectos abiertos que nadie atiende. */
const waiting = (organizationId: string) => sql`from contact c where c.organization_id = ${organizationId} and c.assigned_user_id is null and c.archived_at is null and c.is_draft = false and ${notLab}
  and exists (select 1 from lead l join pipeline_stage p on p.id = l.stage_id where l.organization_id = ${organizationId} and l.contact_id = c.id and l.archived_at is null and p.kind = 'open')`;

export async function countWaiting(organizationId: string): Promise<number> {
  const [row] = (await getDb().execute(sql`select count(*)::int as total ${waiting(organizationId)}`)) as unknown as { total: number }[];
  return row?.total ?? 0;
}

const BATCH = 100;

/** «Repartir ahora»: del más antiguo al más nuevo, hasta que nadie pueda recibir. */
export async function distributeWaiting(organizationId: string, actorUserId: string): Promise<{ assigned: number; waiting: number }> {
  const config = await getDistribution(organizationId);
  const { timezone } = await getBusinessSettings(organizationId);
  const rows = (await getDb().execute(sql`select c.id ${waiting(organizationId)} order by c.created_at limit ${BATCH}`)) as unknown as { id: string }[];
  let assigned = 0;
  for (const { id } of rows) {
    if (!(await pick(organizationId, id, config, timezone, actorUserId))) break;
    assigned++;
  }
  return { assigned, waiting: await countWaiting(organizationId) };
}

/** Veces que un prospecto puede cambiar de manos solo; después le toca decidir a administración. */
const MAX_MOVES = 2;

/**
 * Pasa a otra persona lo que nadie atendió a tiempo. Solo toca lo que asignó el
 * sistema: una asignación hecha a mano se respeta siempre.
 */
export async function reassignUnattended(organizationId: string, now = new Date()): Promise<number> {
  const config = await getDistribution(organizationId);
  if (!config.enabled || !config.reassign.enabled) return 0;
  const { timezone } = await getBusinessSettings(organizationId);
  // Con el negocio cerrado no se mueve nada: quien recibe tampoco podría atenderlo.
  if (openMinutes(new Date(now.getTime() - 60_000), now, config.schedule, timezone) === 0) return 0;
  const H = schema.contactAssignmentHistory;
  const rows = (await getDb().execute(sql`
    select c.id, c.assigned_user_id as user_id, to_char(c.assigned_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as assigned_at
    from contact c
    join lateral (select reason, assigned_user_id from contact_assignment_history h where h.organization_id = ${organizationId} and h.contact_id = c.id order by changed_at desc limit 1) last
      on last.assigned_user_id = c.assigned_user_id and last.reason in ('auto', 'auto_reassign', 'public_choice')
    where c.organization_id = ${organizationId} and c.archived_at is null and ${notLab}
      and c.assigned_at > (now() at time zone 'UTC') - interval '14 days'
      and c.assigned_at <= (now() at time zone 'UTC') - make_interval(mins => ${config.reassign.minutes}::int)
      and ${openProspect(organizationId)}
      and not exists (select 1 from ${humanActivity(organizationId)} a where a.contact_id = c.id and a.at >= c.assigned_at)
    order by c.assigned_at limit ${BATCH}`)) as unknown as { id: string; user_id: string; assigned_at: string }[];
  let moved = 0;
  for (const row of rows) {
    if (openMinutes(new Date(row.assigned_at), now, config.schedule, timezone) < config.reassign.minutes) continue;
    const next = await getDb().transaction(async (tx) => {
      await lock(tx, organizationId);
      const past = await tx.select({ userId: H.assignedUserId, reason: H.reason }).from(H).where(scoped(H.organizationId, organizationId, eq(H.contactId, row.id)));
      if (past.filter((item) => item.reason === "auto_reassign").length >= MAX_MOVES) return null;
      const [contact] = await tx.select({ ficha: schema.contact.ficha }).from(schema.contact).where(scoped(schema.contact.organizationId, organizationId, eq(schema.contact.id, row.id))).limit(1);
      const userId = chooseAdvisor(config, await candidates(tx, organizationId, config, timezone), profileOf(contact?.ficha), past.flatMap((item) => item.userId ?? []));
      return userId && (await setAdvisor(tx, { organizationId, contactId: row.id, from: row.user_id, to: userId, reason: "auto_reassign" })) ? userId : null;
    });
    if (next) { moved++; notify(organizationId, row.id, null); }
  }
  return moved;
}

export type AssignmentRow = { id: string; contactId: string; contact: string; from: string | null; to: string | null; by: string | null; reason: string; at: string };

export async function recentAssignments(organizationId: string, limit = 50): Promise<AssignmentRow[]> {
  const H = schema.contactAssignmentHistory;
  const rows = await getDb().select({ id: H.id, contactId: H.contactId, contact: schema.contact.name, from: H.previousUserId, to: H.assignedUserId, by: H.changedBy, reason: H.reason, at: H.changedAt })
    .from(H).innerJoin(schema.contact, and(eq(schema.contact.id, H.contactId), eq(schema.contact.organizationId, H.organizationId)))
    .where(scoped(H.organizationId, organizationId)).orderBy(desc(H.changedAt), desc(H.id)).limit(limit);
  const ids = [...new Set(rows.flatMap((row) => [row.from, row.to, row.by]).filter((id): id is string => Boolean(id)))];
  const people = ids.length ? await getDb().select({ id: schema.user.id, name: schema.user.name }).from(schema.user).where(inArray(schema.user.id, ids)) : [];
  const nameOf = new Map(people.map((person) => [person.id, person.name]));
  const name = (id: string | null) => (id ? nameOf.get(id) ?? "Ya no está en el equipo" : null);
  return rows.map((row) => ({ ...row, from: name(row.from), to: name(row.to), by: name(row.by), at: row.at.toISOString() }));
}
