import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { isChannel, isAgentCapableChannel } from "@/lib/channels";
import { LAST_MINUTE, MAX_FOLLOW_UPS, dueFollowUp, followUpText, normalizeFollowUps, type FollowUp } from "@/lib/follow-ups";
import { getBusinessSettings } from "@/server/business-settings";
import { isChannelAiDisabled } from "@/server/ai/channel-policy";
import { sendText } from "@/server/inbox/send";
import { isSuspended } from "@/server/saas/access";

/** Cada mensaje deja una fila en `automation_execution`: es lo que impide mandarlo dos veces. */
const PREFIX = "asistente:";
const RULES = Array.from({ length: MAX_FOLLOW_UPS }, (_, index) => `${PREFIX}${index + 2}`);
export const isAssistantFollowUp = (ruleId: string) => ruleId.startsWith(PREFIX);

type Waiting = { id: string; name: string | null; channel: string; inbound: string; outbound: string; ai: boolean; sent: number };

/**
 * Conversaciones donde el asistente escribió al último y el cliente no contesta.
 * Se quedan fuera las que atiende una persona, las que ya tienen cita y las
 * oportunidades cerradas: insistir ahí estorba.
 */
async function waiting(organizationId: string, only?: string): Promise<Waiting[]> {
  return (await getDb().execute(sql`
    select c.id, k.name, c.channel, c.last_inbound_at::text as inbound, last.created_at::text as outbound, last.ai_generated as ai,
      (select count(distinct x.rule_id)::int from automation_execution x where x.organization_id = c.organization_id and x.conversation_id = c.id
        and x.rule_id in (${sql.join(RULES.map((rule) => sql`${rule}`), sql`, `)}) and x.created_at >= c.last_inbound_at) as sent
    from conversation c
    join contact k on k.id = c.contact_id and k.archived_at is null
    join lateral (select m.created_at, m.ai_generated, m.direction, m.status from message m
      where m.organization_id = c.organization_id and m.conversation_id = c.id order by m.created_at desc limit 1) last on true
    where c.organization_id = ${organizationId} and c.is_test = false and c.ai_enabled = true and c.handoff_at is null
      ${only ? sql`and c.id = ${only}` : sql``}
      and c.last_inbound_at > (now() at time zone 'UTC') - make_interval(mins => ${LAST_MINUTE})
      and last.direction = 'out' and last.status <> 'failed' and last.ai_generated = true
      and not exists (select 1 from booking b where b.organization_id = c.organization_id and b.contact_id = c.contact_id
        and b.status = 'agendada' and b.scheduled_at > (now() at time zone 'UTC'))
      and not exists (select 1 from lead l join pipeline_stage s on s.id = l.stage_id where l.organization_id = c.organization_id
        and l.contact_id = c.contact_id and l.archived_at is null and s.kind in ('won', 'lost'))
    order by last.created_at limit 200`)) as unknown as Waiting[];
}
const utc = (value: string) => new Date(`${value.replace(" ", "T")}Z`);
const hourIn = (now: Date, timezone: string) => Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: timezone }).format(now));

const p = schema.agentProfile;
const channelOn = (disabled: unknown, channel: string) => isChannel(channel) && isAgentCapableChannel(channel) && !isChannelAiDisabled(disabled as never, channel);

function due(row: Waiting, list: FollowUp[], timezone: string, now: Date): number | null {
  return dueFollowUp({ list, sent: row.sent, lastInboundAt: utc(row.inbound), lastOutboundAt: utc(row.outbound), now, hour: hourIn(now, timezone) });
}

/** Cada minuto: forma en la cola los mensajes que ya tocan. */
export async function scanFollowUps(now = new Date()): Promise<number> {
  const db = getDb();
  const profiles = await db.select({ organizationId: p.organizationId, followUps: p.followUps, disabledChannels: p.disabledChannels }).from(p)
    .where(and(eq(p.enabled, true), sql`${p.followUps} @> '[{"enabled": true}]'::jsonb`));
  let queued = 0;
  for (const profile of profiles) {
    const { organizationId } = profile;
    if (await isSuspended(organizationId)) continue;
    const list = normalizeFollowUps(profile.followUps);
    const [{ timezone }, rows] = await Promise.all([getBusinessSettings(organizationId), waiting(organizationId)]);
    for (const row of rows) {
      const index = due(row, list, timezone, now);
      if (index === null || !channelOn(profile.disabledChannels, row.channel)) continue;
      // El índice único de la tabla impide formar dos veces el mismo.
      const added = await db.insert(schema.automationExecution).values({
        id: newId("automationExecution"), organizationId, conversationId: row.id, ruleId: RULES[index]!, triggeredBy: "no_reply",
        status: "queued", scheduledAt: now, createdAt: now, updatedAt: now,
      }).onConflictDoNothing().returning({ id: schema.automationExecution.id });
      queued += added.length;
    }
  }
  return queued;
}

/** Manda el mensaje si todo sigue igual. Devuelve por qué no, o nada si salió. */
export async function sendFollowUp(organizationId: string, conversationId: string, ruleId: string): Promise<string | void> {
  const index = RULES.indexOf(ruleId);
  const [profile] = await getDb().select({ enabled: p.enabled, followUps: p.followUps, disabledChannels: p.disabledChannels }).from(p)
    .where(scoped(p.organizationId, organizationId)).limit(1);
  const next = profile?.enabled ? normalizeFollowUps(profile.followUps)[index] : undefined;
  if (!next?.enabled) return "El mensaje de seguimiento está apagado";
  const [row] = await waiting(organizationId, conversationId);
  if (!row || !channelOn(profile!.disabledChannels, row.channel)) return "El cliente contestó, lo atiende una persona o ya se cerró la ventana de 24 horas";
  await sendText({ organizationId, conversationId, text: followUpText(next.text, row.name), aiGenerated: true });
}

/** Al cambiar los mensajes, lo que estaba formado se vuelve a decidir con lo nuevo. */
export async function dropQueuedFollowUps(organizationId: string): Promise<void> {
  const x = schema.automationExecution;
  await getDb().delete(x).where(scoped(x.organizationId, organizationId, and(eq(x.status, "queued"), inArray(x.ruleId, RULES))));
}
