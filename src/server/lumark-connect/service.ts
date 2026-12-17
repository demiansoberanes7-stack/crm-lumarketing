import { and, asc, eq, ne } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { getEnv } from "@/lib/env";
import { absoluteConnectAssetUrl } from "@/lib/connect/catalog";
import { primaryImagesByProducts } from "@/server/catalog/images";
import { teamRoleLabel } from "@/lib/auth/team-roles";
import { newId } from "@/lib/db/ids";
import { contactRepository } from "@/modules/contacts/infrastructure/contact-write-repository";
import type { ContactInsertValues } from "@/modules/contacts/domain/ports";
import type { ConnectAuth } from "@/server/connect/auth";
import { normalizeContactPhone, normalizeMx } from "@/modules/contacts/domain/phone";
import { contactEffects } from "@/modules/contacts/infrastructure/contact-effects";
import { createBusinessEvent, ensureBusinessEventOutboxSchema, toOutboxValues } from "@/lib/events/business";
import { createHash } from "node:crypto";

export type LumarkProperty = {
  id: string;
  title: string;
  subtitle: string | null;
  image: string | null;
  url: string;
};

export type LumarkTeamMember = {
  id: string;
  name: string;
  role: string;
  phone: string | null;
  email: string;
  avatar: string | null;
};

export type LumarkContactInput = {
  name: string;
  phone?: string | null;
  email?: string | null;
  message: string;
  propertyId: string;
  creditType?: string | null;
  budget?: string | null;
  zoneOfInterest?: string | null;
  attribution?: Record<string, string>;
  privacyConsent: true;
  idempotencyKey: string;
};

export function lumarkLeadRequestEventId(integrationId: string, idempotencyKey: string): string {
  const digest = createHash("sha256").update(`${integrationId}:${idempotencyKey}`).digest("hex");
  return `evt_wp_${digest}`;
}

/** Inventario de propiedades activas (`tipo = 'inmueble'`, estado no retirado). */
export async function getLumarkConnectProperties(
  auth: ConnectAuth
): Promise<LumarkProperty[]> {
  const rows = await getDb()
    .select()
    .from(schema.catalogProduct)
    .where(
      scoped(
        schema.catalogProduct.organizationId,
        auth.organizationId,
        and(
          eq(schema.catalogProduct.tipo, "inmueble"),
          ne(schema.catalogProduct.estado, "retirado")
        )
      )
    )
    .orderBy(asc(schema.catalogProduct.name));

  if (rows.length === 0) return [];

  const ids = rows.map((row) => row.id);
  const primary = await primaryImagesByProducts(auth.organizationId, ids);
  const baseUrl = getEnv().APP_BASE_URL;

  return rows.map((row) => {
    const imageRow = primary[row.id];
    const image = imageRow ? absoluteConnectAssetUrl(imageRow.url, baseUrl) : null;
    return {
      id: row.id,
      title: row.name,
      subtitle:
        row.description ?? row.shortDescription ?? row.longDescription ?? null,
      image,
      url: `/api/catalog/${row.id}`,
    };
  });
}

/** Miembros y administradores de la organización. */
export async function getLumarkConnectTeam(
  auth: ConnectAuth
): Promise<LumarkTeamMember[]> {
  const rows = await getDb()
    .select({
      id: schema.member.id,
      name: schema.user.name,
      email: schema.user.email,
      image: schema.user.image,
      role: schema.member.role,
    })
    .from(schema.member)
    .innerJoin(schema.user, eq(schema.user.id, schema.member.userId))
    .where(scoped(schema.member.organizationId, auth.organizationId))
    .orderBy(asc(schema.user.name));

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    role: teamRoleLabel(row.role),
    phone: null,
    email: row.email,
    avatar: row.image,
  }));
}

/**
 * Registra una solicitud aprobada para una propiedad publicada.
 * El contenido y la identidad se resuelven en el CRM; WordPress nunca es dueño
 * de precio, catálogo ni estado de la propiedad.
 */
export async function createLumarkConnectContact(
  auth: ConnectAuth,
  input: LumarkContactInput,
  integration: typeof schema.connectIntegration.$inferSelect,
  property: Record<string, unknown>
): Promise<{ contactId: string; leadId: string | null; duplicateContact: boolean }> {
  if (integration.id !== auth.integrationId || integration.organizationId !== auth.organizationId
    || String(property.id ?? "") !== input.propertyId) {
    throw new Error("La propiedad no pertenece al contexto de integración");
  }
  const phone = input.phone ? normalizeMx(normalizeContactPhone(input.phone)) : null;
  const email = input.email?.trim().toLowerCase() || null;
  const fields = {
    channel: "whatsapp",
    normalizedIdentity: phone ?? "",
    name: input.name.trim(),
    email,
    externalId: null,
  };
  const identityResult = await contactRepository.searchIdentities(
    auth.organizationId,
    fields,
    { minScore: 1 }
  );
  const existing = identityResult.matches.find((candidate) =>
    (phone !== null && normalizeMx(normalizeContactPhone(candidate.normalizedIdentity)) === phone)
    || (email !== null && candidate.email?.trim().toLowerCase() === email)
  );
  let contactId = existing?.contactId ?? newId("contact");
  let duplicateContact = Boolean(existing);
  if (existing) {
    const set: Record<string, unknown> = { name: input.name.trim() };
    if (email) set.email = email;
    if (phone) {
      set.phone = phone;
      set.waIdentity = phone;
    }
    await contactRepository.updateFields(auth.organizationId, contactId, set, { now: new Date() });
  } else {
  const values: ContactInsertValues = {
    id: contactId,
    organizationId: auth.organizationId,
    name: input.name.trim(),
    assignedUserId: null,
    assignedAt: null,
    createdBy: null,
    phone,
    waIdentity: phone ?? `draft:${contactId}`,
    notes: null,
    source: "wordpress",
    email,
    creditType: input.creditType ?? null,
    budget: input.budget ?? null,
    zoneOfInterest: input.zoneOfInterest ?? null,
    medium: null,
    mediumDetail: null,
    customerSince: null,
    customerStatus: null,
    isDraft: false,
  };

    const contactCreated = createBusinessEvent({
      type: "contact.created",
      organizationId: auth.organizationId,
      source: "integration",
      payload: {
        contactId,
        name: values.name,
        phone,
        source: "wordpress",
        actorUserId: null,
      },
    });
    const result = await contactRepository.insert(values, {
      event: contactCreated,
      aggregate: { type: "contact", id: contactId },
    });
    if (!result.inserted || !result.contact) {
      const recovered = phone
        ? await contactRepository.findByWaIdentity(auth.organizationId, phone)
        : null;
      if (!recovered) throw new Error("No se pudo guardar la solicitud de contacto");
      contactId = recovered.id;
      duplicateContact = true;
    }
  }

  const stage = await contactEffects.firstStage(auth.organizationId, "prospectos");
  const lead = stage
    ? await contactEffects.createLead({
        organizationId: auth.organizationId,
        contactId,
        stageId: stage.id,
        source: "sistema",
        actorUserId: null,
      })
    : null;
  const leadId = lead && "id" in lead ? lead.id : null;
  const propertyName = String(property.name ?? "propiedad");
  const allowedAttribution = new Set(["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gclid", "fbclid", "referrer", "landingPage"]);
  const attribution = Object.fromEntries(Object.entries(input.attribution ?? {})
    .filter(([key, value]) => allowedAttribution.has(key) && typeof value === "string")
    .map(([key, value]) => [key, String(value).slice(0, 200)]));
  const requestMessage = [
    `Solicitud de WordPress sobre ${propertyName} (${input.propertyId}).`,
    input.message.trim(),
    Object.keys(attribution).length ? `Atribución: ${JSON.stringify(attribution)}` : "",
    `Consentimiento de privacidad: aceptado (${new Date().toISOString()}).`,
  ].filter(Boolean).join("\n");
  const noteId = newId("contactNote");
  await getDb().insert(schema.contactNote).values({
    id: noteId,
    organizationId: auth.organizationId,
    contactId,
    body: requestMessage.slice(0, 4000),
    source: "wordpress",
    createdBy: null,
  });

  const event = createBusinessEvent({
    type: "wordpress.lead.request.received",
    organizationId: auth.organizationId,
    source: "integration",
    eventId: lumarkLeadRequestEventId(auth.integrationId, input.idempotencyKey),
    payload: {
      integrationId: auth.integrationId,
      contactId,
      leadId,
      propertyId: input.propertyId,
      source: "wordpress",
      privacyConsent: true,
      privacyConsentVersion: "wordpress-form-v1",
      attribution,
    },
  });
  await ensureBusinessEventOutboxSchema();
  await getDb().insert(schema.businessEventOutbox).values(
    toOutboxValues(event, { type: "lead-request", id: leadId ?? contactId })
  );
  return { contactId, leadId, duplicateContact };
}
