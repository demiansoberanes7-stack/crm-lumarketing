import { asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { canManageTeam } from "@/lib/auth/team-roles";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { ADS_CONSENT, adsConsents } from "@/server/consents/ads";
import { ensureConsentSchema } from "@/server/consents/schema";
import { syncAudiences } from "@/server/meta-audiences/service";

export const dynamic = "force-dynamic";

export const GET = withAuth(async (session) => {
  if (!canManageTeam(session.role)) return apiError(403, "forbidden", "Solo administración puede gestionar consentimientos.");
  await ensureConsentSchema();
  const rows = await getDb().select({
    id: schema.contact.id,
    name: schema.contact.name,
    phone: schema.contact.phone,
    channel: schema.contact.channel,
    consentAt: schema.contact.waMarketingOptInAt,
    consentSource: schema.contact.waMarketingOptInSource,
    consentBy: schema.user.name,
  }).from(schema.contact)
    .leftJoin(schema.user, eq(schema.user.id, schema.contact.waMarketingOptInBy))
    .where(scoped(schema.contact.organizationId, session.organizationId))
    .orderBy(asc(schema.contact.name))
    .limit(1000);
  const events = await getDb().select({
    id: schema.contactConsentEvent.id,
    contactId: schema.contactConsentEvent.contactId,
    consent: schema.contactConsentEvent.consent,
    action: schema.contactConsentEvent.action,
    source: schema.contactConsentEvent.source,
    createdAt: schema.contactConsentEvent.createdAt,
    actorName: schema.user.name,
  }).from(schema.contactConsentEvent)
    .leftJoin(schema.user, eq(schema.user.id, schema.contactConsentEvent.recordedBy))
    .where(scoped(schema.contactConsentEvent.organizationId, session.organizationId))
    .orderBy(desc(schema.contactConsentEvent.createdAt))
    .limit(5000);
  const ads = await adsConsents(session.organizationId);
  return Response.json({
    consents: rows.map((row) => ({ ...row, adsConsent: ads.has(row.id) })),
    history: events,
  });
});

const consentSchema = z.object({
  contactId: z.string().min(1).max(255),
  granted: z.boolean(),
  consent: z.enum(["whatsapp_marketing", ADS_CONSENT]).default("whatsapp_marketing"),
  source: z.string().trim().min(2).max(120).optional(),
}).refine((value) => !value.granted || Boolean(value.source), {
  path: ["source"], message: "Indica el medio por el que el contacto otorgó autorización.",
});

export const POST = withAuth(async (session, req: Request) => {
  if (!canManageTeam(session.role)) return apiError(403, "forbidden", "Solo administración puede gestionar consentimientos.");
  await ensureConsentSchema();
  const body = await parseBody(req, consentSchema);
  if (!body.ok) return body.response;
  const db = getDb();
  const [contact] = await db.select({
    id: schema.contact.id,
    waMarketingOptInAt: schema.contact.waMarketingOptInAt,
    waMarketingOptInSource: schema.contact.waMarketingOptInSource,
  }).from(schema.contact).where(scoped(
    schema.contact.organizationId, session.organizationId, eq(schema.contact.id, body.data.contactId)
  )).limit(1);
  if (!contact) return apiError(404, "not_found", "Cliente no encontrado.");
  const now = new Date();
  const forAds = body.data.consent === ADS_CONSENT;
  const current = forAds ? (await adsConsents(session.organizationId, contact.id)).has(contact.id) : Boolean(contact.waMarketingOptInAt);
  if (body.data.granted && current) {
    return apiError(409, "already_granted", "El contacto ya tiene autorización vigente.");
  }
  if (!body.data.granted && !current) {
    return apiError(409, "not_granted", "El contacto no tiene una autorización vigente que revocar.");
  }
  await db.transaction(async (tx) => {
    if (!forAds) await tx.update(schema.contact).set({
      waMarketingOptInAt: body.data.granted ? now : null,
      waMarketingOptInSource: body.data.granted ? body.data.source! : null,
      waMarketingOptInBy: body.data.granted ? session.userId : null,
      updatedAt: now,
    }).where(scoped(schema.contact.organizationId, session.organizationId, eq(schema.contact.id, contact.id)));
    await tx.insert(schema.contactConsentEvent).values({
      id: newId("contactConsentEvent"),
      organizationId: session.organizationId,
      contactId: contact.id,
      consent: body.data.consent,
      action: body.data.granted ? "granted" : "revoked",
      source: body.data.granted ? body.data.source! : forAds ? null : contact.waMarketingOptInSource,
      recordedBy: session.userId,
      createdAt: now,
    });
  });
  // Quien retira su permiso sale de los públicos de Meta sin esperar la siguiente vuelta.
  if (forAds && !body.data.granted) void syncAudiences(session.organizationId);
  return Response.json({ ok: true, contactId: contact.id, granted: body.data.granted, changedAt: now });
});
