import { and, eq, isNotNull, lt } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { leadFicha, leadNote, type ChannelLead } from "@/lib/global-channel/lead";
import { upsertFicha } from "@/server/bot/ficha";
import { createContact } from "@/server/contacts";
import { createLeadForContact } from "@/server/inbox/lead-activity";
import { distributeContact } from "@/server/distribution/assign";
import { recordWebTouch } from "@/server/attribution/touch";
import type { ChannelContext } from "./authorize";
import { findChannelProperty } from "./inventory";

export type RegisterLeadResult =
  | { ok: true; duplicateRequest: boolean }
  | { ok: false; status: number; code: string; message: string };

/** `status_code` de un envío reclamado que todavía no termina. */
const IN_PROGRESS = 102;
const CLAIM_TIMEOUT_MS = 60_000;

/** Reserva el envío. La web reintenta: sin esto, un timeout duplicaría la solicitud. */
async function claimRequest(
  ctx: ChannelContext,
  requestId: string | null
): Promise<{ state: "claimed"; id: string } | { state: "done" } | { state: "busy" }> {
  const db = getDb();
  const id = newId("globalChannelEvent");
  const inserted = await db
    .insert(schema.globalChannelEvent)
    .values({
      id,
      organizationId: ctx.channel.organizationId,
      channelId: ctx.channel.id,
      action: "lead.recibido",
      statusCode: IN_PROGRESS,
      origin: ctx.origin,
      requestId,
    })
    .onConflictDoNothing({
      target: [schema.globalChannelEvent.channelId, schema.globalChannelEvent.requestId],
      where: isNotNull(schema.globalChannelEvent.requestId),
    })
    .returning({ id: schema.globalChannelEvent.id });
  if (inserted[0]) return { state: "claimed", id };

  const sameRequest = and(
    eq(schema.globalChannelEvent.channelId, ctx.channel.id),
    eq(schema.globalChannelEvent.requestId, requestId ?? "")
  );
  // Un proceso que murió a medias no puede bloquear los reintentos para siempre.
  const [recovered] = await db
    .update(schema.globalChannelEvent)
    .set({ createdAt: new Date() })
    .where(scoped(
      schema.globalChannelEvent.organizationId,
      ctx.channel.organizationId,
      sameRequest,
      eq(schema.globalChannelEvent.statusCode, IN_PROGRESS),
      lt(schema.globalChannelEvent.createdAt, new Date(Date.now() - CLAIM_TIMEOUT_MS))
    ))
    .returning({ id: schema.globalChannelEvent.id });
  if (recovered) return { state: "claimed", id: recovered.id };

  const [existing] = await db
    .select({ statusCode: schema.globalChannelEvent.statusCode })
    .from(schema.globalChannelEvent)
    .where(scoped(schema.globalChannelEvent.organizationId, ctx.channel.organizationId, sameRequest))
    .limit(1);
  return { state: existing && existing.statusCode !== IN_PROGRESS ? "done" : "busy" };
}

/**
 * Da de alta el lead en Prospectos de la instancia principal, que atiende toda la
 * web. Si cita una propiedad, la nota dice de qué instancia es. Un teléfono
 * conocido no se duplica: suma la nota y reabre su oportunidad.
 */
export async function registerChannelLead(ctx: ChannelContext, lead: ChannelLead): Promise<RegisterLeadResult> {
  const claim = await claimRequest(ctx, lead.requestId ?? null);
  if (claim.state === "done") return { ok: true, duplicateRequest: true };
  if (claim.state === "busy") {
    return { ok: false, status: 409, code: "in_progress", message: "La solicitud se está registrando; reintenta en un minuto." };
  }
  const event = scoped(
    schema.globalChannelEvent.organizationId,
    ctx.channel.organizationId,
    eq(schema.globalChannelEvent.id, claim.id)
  );
  try {
    const property = lead.propertyId ? await findChannelProperty(ctx.channel.id, lead.propertyId) : null;
    const result = await saveContact(ctx, lead, property ? `${property.name} (${property.organizationName})` : null);
    if (!result.ok) {
      await getDb().delete(schema.globalChannelEvent).where(event);
      return result;
    }
    // Sin datos personales en la bitácora: el lead vive en Prospectos.
    await getDb().update(schema.globalChannelEvent)
      .set({ statusCode: 201, detail: lead.leadType })
      .where(event);
    return { ok: true, duplicateRequest: false };
  } catch (error) {
    // Liberar la reserva permite que el reintento de la web sí lo registre.
    await getDb().delete(schema.globalChannelEvent).where(event).catch(() => undefined);
    throw error;
  }
}

async function saveContact(
  ctx: ChannelContext,
  lead: ChannelLead,
  propertyName: string | null
): Promise<{ ok: true } | Extract<RegisterLeadResult, { ok: false }>> {
  const { organizationId } = ctx.channel;
  const created = await createContact({
    organizationId,
    actorUserId: null,
    name: lead.name,
    phone: lead.phone,
    source: "landing",
    medium: "sitio_web",
  });
  let contactId: string;
  if (created.ok) {
    contactId = created.contact.id;
  } else if (created.code === "duplicate" && created.contact) {
    contactId = created.contact.id;
    await getDb()
      .update(schema.contact)
      .set({ archivedAt: null, updatedAt: new Date() })
      .where(scoped(schema.contact.organizationId, organizationId, eq(schema.contact.id, contactId)));
    await createLeadForContact({ organizationId, contactId, source: "sistema", actorUserId: null, at: new Date() });
  } else {
    return { ok: false, status: 422, code: created.code, message: created.message };
  }

  const db = getDb();
  // El formulario es público: no puede cambiar los datos de un cliente que ya
  // existe con solo saber su teléfono. Lo que envió queda completo en la nota.
  if (created.ok) await upsertFicha({ organizationId, contactId, ficha: leadFicha(lead, propertyName) });
  await db.insert(schema.contactNote).values({
    id: newId("contactNote"),
    organizationId,
    contactId,
    body: leadNote(lead, ctx.channel.name, propertyName),
    source: "web",
    createdBy: null,
  });
  await distributeContact(organizationId, contactId, "web");
  await recordWebTouch({ organizationId, contactId, isNew: created.ok, tracking: lead.tracking, dedupeKey: lead.requestId ? `web:${ctx.channel.id}:${lead.requestId}` : null });
  return { ok: true };
}
