import { createHash } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import type { Distribution } from "@/lib/lead-distribution";
import { answersToFicha, checkAnswers, QUESTION_IDS, QUESTIONS, type AttentionRequest } from "@/lib/lead-questions";
import { publicAdvisors } from "@/server/advisor-portal/profile";
import { recordDeclaredTouch } from "@/server/attribution/touch";
import { upsertFicha } from "@/server/bot/ficha";
import { ADS_CONSENT } from "@/server/consents/ads";
import { ensureConsentSchema } from "@/server/consents/schema";
import { createContact } from "@/server/contacts";
import { applyRulePriority, assignTo, distributeContact } from "@/server/distribution/assign";
import { createLeadForContact } from "@/server/inbox/lead-activity";
import { recordEvent } from "@/server/notifications/events";
import { findLandingItem, type LandingBusiness } from "./inventory-landing";
import { resolveLandingAdvisor } from "./landing-metrics";

export type AttentionResult = { ok: true } | { ok: false; status: number; message: string; fields?: Record<string, string> };

/**
 * Alguien pidió atención desde la página pública. Queda como prospecto con lo que
 * contestó y se asigna: a quien eligió, a quien le compartió el enlace o a quien
 * toque según el reparto. Un teléfono conocido no se duplica ni cambia de asesor.
 */
export async function requestAttention(business: LandingBusiness, config: Distribution, input: AttentionRequest): Promise<AttentionResult> {
  const { organizationId } = business;
  const checked = checkAnswers(config.page.questions, input.answers);
  if (!checked.ok) return { ok: false, status: 422, message: "Revisa las respuestas marcadas.", fields: checked.fields };

  const db = getDb();
  // Misma clave, misma nota: reintentar con mala señal no registra dos veces la solicitud.
  const noteId = `ctn_${createHash("sha256").update(`${organizationId}:${input.requestId}`).digest("hex").slice(0, 32)}`;
  const N = schema.contactNote;
  const [done] = await db.select({ id: N.id }).from(N).where(scoped(N.organizationId, organizationId, eq(N.id, noteId))).limit(1);
  if (done) return { ok: true };

  const chosen = input.advisor ? (await publicAdvisors(organizationId, config)).find((advisor) => advisor.code === input.advisor) : null;
  if (input.advisor && !chosen) return { ok: false, status: 409, message: "Ese asesor ya no está disponible. Elige otro." };
  const [shared, property] = await Promise.all([
    chosen ? null : resolveLandingAdvisor(organizationId, input.code),
    input.propertyId ? findLandingItem(business, input.propertyId) : null,
  ]);

  // Una ficha antigua pudo guardarse sin el 52.
  const identities = [input.phone, ...(input.phone.startsWith("52") ? [input.phone.slice(2)] : [])];
  const C = schema.contact;
  const [saved] = await db.select({ id: C.id, assigned: C.assignedUserId }).from(C)
    .where(scoped(C.organizationId, organizationId, and(eq(C.channel, "whatsapp"), inArray(C.waIdentity, identities)))).limit(1);
  let known = saved ?? null;
  let contactId = saved?.id;
  if (!contactId) {
    const created = await createContact({ organizationId, actorUserId: null, name: input.name, phone: input.phone, source: "landing", medium: "sitio_web" });
    if (created.ok) contactId = created.contact.id;
    else if (created.code === "duplicate" && created.contact) {
      contactId = created.contact.id;
      known = { id: contactId, assigned: null };
    } else return { ok: false, status: 422, message: created.message };
  }

  const ficha: Record<string, string> = {
    ...answersToFicha(checked.answers),
    ...(input.email ? { email: input.email } : {}),
    ...(property ? { propiedad_interes: property.title } : {}),
    ...(input.campaign ? { campaña: input.campaign } : {}),
  };
  if (!known) {
    await upsertFicha({ organizationId, contactId, ficha });
    await applyRulePriority(organizationId, contactId, ficha);
  } else {
    // El formulario es público: no cambia los datos de quien ya existe; todo va en la nota.
    await db.update(C).set({ archivedAt: null, updatedAt: new Date() }).where(scoped(C.organizationId, organizationId, eq(C.id, contactId)));
    await createLeadForContact({ organizationId, contactId, source: "sistema", actorUserId: null, at: new Date() });
  }

  const lines: [string, string | undefined][] = [
    ["Nombre", input.name], ["Correo", input.email], ["Propiedad", property ? [property.title, property.code].filter(Boolean).join(", ") : ""],
    ["Asesor que eligió", chosen?.name], ["Campaña", input.campaign], ["Origen", input.origin],
    ...QUESTION_IDS.map((id): [string, string | undefined] => [QUESTIONS[id].label, checked.answers[id]]),
  ];
  const [noted] = await db.insert(N).values({
    id: noteId, organizationId, contactId, source: "web", createdBy: null,
    body: ["Pidió que lo atienda un asesor desde la página del inventario.", ...lines.filter(([, value]) => value).map(([label, value]) => `${label}: ${value}`), "Aceptó que lo contacten sobre esta solicitud."].join("\n"),
  }).onConflictDoNothing().returning({ id: N.id });
  if (!noted) return { ok: true };

  const target = chosen?.userId ?? shared?.userId;
  if (target) await assignTo(organizationId, contactId, target, chosen ? "public_choice" : "landing_link");
  else await distributeContact(organizationId, contactId, "web");
  // Ya tenía asesor: no cambia de manos, pero esa persona debe enterarse.
  if (known?.assigned) void recordEvent({ organizationId, type: "contact.request", subject: { type: "contact", id: contactId }, actorUserId: null });

  const seen = input.tracking;
  await recordDeclaredTouch({
    organizationId, contactId, medium: "sitio_web", isNew: !known, dedupeKey: `web:${input.requestId}`,
    source: input.origin || seen?.utm_source || "landing", campaignName: input.campaign || seen?.utm_campaign || null,
    utms: {
      utmSource: seen?.utm_source || input.origin || null, utmMedium: seen?.utm_medium || null, utmCampaign: seen?.utm_campaign || input.campaign || null,
      utmContent: seen?.utm_content || null, utmTerm: seen?.utm_term || null,
    },
    ...(seen?.click_id && seen.click_id_type ? { clickId: seen.click_id, clickIdType: seen.click_id_type } : {}),
    landingPath: seen?.path || null,
  });
  await ensureConsentSchema();
  const consents = ["contacto_solicitud", ...(input.adsConsent && config.page.adsConsent ? [ADS_CONSENT] : [])];
  await db.insert(schema.contactConsentEvent).values(consents.map((consent) => ({
    id: newId("contactConsentEvent"), organizationId, contactId, consent, action: "granted", source: "Página del inventario", recordedBy: null,
  })));
  return { ok: true };
}
