import { mine } from "@/server/auth/advisor-scope";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { ensureCatalogFichaSchema } from "@/server/catalog/ficha-schema";
import { validateProjectMember } from "@/server/projects/members";
import { ensurePropertyOffersSchema } from "./schema";

export type PropertyOfferEventKind = "oferta_inicial" | "contraoferta" | "aceptada" | "rechazada" | "nota";

/** Último contacto que quedó vinculado a cada propiedad mediante una oferta. */
export async function linkedContactsForProperties(organizationId: string, propertyIds: string[], assignedUserId?: string) {
  if (!propertyIds.length) return new Map<string, { contactId: string; contactName: string }>();
  await ensurePropertyOffersSchema();
  const rows = await getDb().select({
    propertyId: schema.propertyOffer.propertyId,
    contactId: schema.propertyOffer.contactId,
    contactName: schema.contact.name,
  }).from(schema.propertyOffer)
    .innerJoin(schema.contact, and(
      eq(schema.contact.id, schema.propertyOffer.contactId),
      eq(schema.contact.organizationId, organizationId)
    ))
    .where(scoped(
      schema.propertyOffer.organizationId,
      organizationId,
      inArray(schema.propertyOffer.propertyId, propertyIds),
      assignedUserId ? eq(schema.contact.assignedUserId, assignedUserId) : undefined
    ))
    .orderBy(desc(schema.propertyOffer.updatedAt), desc(schema.propertyOffer.createdAt));
  const linked = new Map<string, { contactId: string; contactName: string }>();
  for (const row of rows) {
    if (!linked.has(row.propertyId)) linked.set(row.propertyId, { contactId: row.contactId, contactName: row.contactName });
  }
  return linked;
}

export async function listPropertyOffers(organizationId: string, advisorUserId: string | null = null) {
  await ensurePropertyOffersSchema();
  await ensureCatalogFichaSchema();
  const rows = await getDb()
    .select({
      offer: schema.propertyOffer,
      contactName: schema.contact.name,
      contactTypeKey: schema.contact.contactType,
      propertyName: schema.catalogProduct.name,
      propertyCharacteristics: schema.catalogProduct.caracteristicas,
      advisorName: schema.user.name,
    })
    .from(schema.propertyOffer)
    .innerJoin(schema.contact, and(
      eq(schema.contact.id, schema.propertyOffer.contactId),
      eq(schema.contact.organizationId, organizationId)
    ))
    .innerJoin(schema.catalogProduct, and(
      eq(schema.catalogProduct.id, schema.propertyOffer.propertyId),
      eq(schema.catalogProduct.organizationId, organizationId)
    ))
    .leftJoin(schema.user, eq(schema.user.id, schema.propertyOffer.advisorUserId))
    .where(scoped(schema.propertyOffer.organizationId, organizationId, advisorUserId ? mine.offer(advisorUserId) : undefined))
    .orderBy(desc(schema.propertyOffer.updatedAt))
    .limit(200);
  return rows.map(({ offer, contactName, contactTypeKey, propertyName, propertyCharacteristics, advisorName }) => ({
    ...offer,
    contactName,
    contactType: contactTypeKey === "cliente" ? "cliente" as const : "prospecto" as const,
    propertyName,
    propertyCode: Object.entries(propertyCharacteristics ?? {}).find(([key]) => ["código", "codigo", "code"].includes(key.trim().toLowerCase()))?.[1] ?? null,
    advisorName,
  }));
}

export async function createPropertyOffer(input: {
  organizationId: string;
  actorUserId: string;
  contactId: string;
  propertyId: string;
  advisorUserId?: string | null;
  message?: string | null;
}) {
  await ensurePropertyOffersSchema();
  await ensureCatalogFichaSchema();
  const db = getDb();
  const [contact] = await db.select({ id: schema.contact.id, assignedUserId: schema.contact.assignedUserId }).from(schema.contact)
    .where(scoped(schema.contact.organizationId, input.organizationId, eq(schema.contact.id, input.contactId))).limit(1);
  if (!contact) throw new Error("Selecciona un cliente o prospecto de esta organización.");

  const [property] = await db.select({ id: schema.catalogProduct.id, tipo: schema.catalogProduct.tipo, price: schema.catalogProduct.price, currency: schema.catalogProduct.currency }).from(schema.catalogProduct)
    .where(scoped(schema.catalogProduct.organizationId, input.organizationId, eq(schema.catalogProduct.id, input.propertyId))).limit(1);
  if (!property || property.tipo !== "inmueble") throw new Error("Selecciona una propiedad válida del inventario.");

  const advisorUserId = input.advisorUserId === undefined ? contact.assignedUserId : input.advisorUserId;
  await validateProjectMember(input.organizationId, advisorUserId);
  const amount = property.price;
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error("El monto de la oferta debe ser mayor a cero.");

  const id = newId("propertyOffer");
  const code = `OFR-${id.replace(/[^a-z0-9]/gi, "").slice(-8).toUpperCase()}`;
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx.insert(schema.propertyOffer).values({
      id,
      organizationId: input.organizationId,
      code,
      contactId: input.contactId,
      propertyId: input.propertyId,
      advisorUserId: advisorUserId ?? null,
      status: "negociacion",
      currency: property.currency,
      askingPriceCents: property.price,
      currentAmountCents: amount,
      notes: null,
      createdBy: input.actorUserId,
      createdAt: now,
      updatedAt: now,
    });
    await tx.insert(schema.propertyOfferEvent).values({
      id: newId("propertyOfferEvent"),
      organizationId: input.organizationId,
      offerId: id,
      kind: "oferta_inicial",
      amountCents: amount,
      message: input.message?.trim() || null,
      actorUserId: input.actorUserId,
      createdAt: now,
    });
  });
  return { id, code };
}

export async function getPropertyOffer(organizationId: string, offerId: string) {
  await ensurePropertyOffersSchema();
  await ensureCatalogFichaSchema();
  const db = getDb();
  const [row] = await db
    .select({
      offer: schema.propertyOffer,
      contactName: schema.contact.name,
      contactPhone: schema.contact.phone,
      contactTypeKey: schema.contact.contactType,
      propertyName: schema.catalogProduct.name,
      propertyCharacteristics: schema.catalogProduct.caracteristicas,
      propertyDescription: schema.catalogProduct.description,
      advisorName: schema.user.name,
    })
    .from(schema.propertyOffer)
    .innerJoin(schema.contact, and(
      eq(schema.contact.id, schema.propertyOffer.contactId),
      eq(schema.contact.organizationId, organizationId)
    ))
    .innerJoin(schema.catalogProduct, and(
      eq(schema.catalogProduct.id, schema.propertyOffer.propertyId),
      eq(schema.catalogProduct.organizationId, organizationId)
    ))
    .leftJoin(schema.user, eq(schema.user.id, schema.propertyOffer.advisorUserId))
    .where(scoped(schema.propertyOffer.organizationId, organizationId, eq(schema.propertyOffer.id, offerId)))
    .limit(1);
  if (!row) return null;
  const events = await db.select().from(schema.propertyOfferEvent)
    .where(scoped(schema.propertyOfferEvent.organizationId, organizationId, eq(schema.propertyOfferEvent.offerId, offerId)))
    .orderBy(asc(schema.propertyOfferEvent.createdAt), asc(schema.propertyOfferEvent.id));
  const propertyCode = Object.entries(row.propertyCharacteristics ?? {}).find(([key]) => ["código", "codigo", "code"].includes(key.trim().toLowerCase()))?.[1] ?? null;
  return {
    ...row.offer,
    contactName: row.contactName,
    contactPhone: row.contactPhone,
    contactType: row.contactTypeKey === "cliente" ? "cliente" as const : "prospecto" as const,
    propertyName: row.propertyName,
    propertyCode,
    propertyDescription: row.propertyDescription,
    advisorName: row.advisorName,
    events,
  };
}

export async function addPropertyOfferEvent(input: {
  organizationId: string;
  actorUserId: string;
  offerId: string;
  kind: PropertyOfferEventKind;
  amountCents?: number | null;
  message?: string | null;
}) {
  await ensurePropertyOffersSchema();
  const db = getDb();
  const [offer] = await db.select().from(schema.propertyOffer)
    .where(scoped(schema.propertyOffer.organizationId, input.organizationId, eq(schema.propertyOffer.id, input.offerId))).limit(1);
  if (!offer) return { ok: false as const, code: "not_found" };
  if (input.kind === "contraoferta" && (!Number.isSafeInteger(input.amountCents) || (input.amountCents ?? 0) <= 0)) {
    return { ok: false as const, code: "invalid_amount" };
  }
  const now = new Date();
  const status = input.kind === "aceptada" ? "aceptada" : input.kind === "rechazada" ? "rechazada" : input.kind === "contraoferta" ? "negociacion" : offer.status;
  const amount = input.amountCents ?? offer.currentAmountCents;
  await db.transaction(async (tx) => {
    await tx.insert(schema.propertyOfferEvent).values({
      id: newId("propertyOfferEvent"),
      organizationId: input.organizationId,
      offerId: offer.id,
      kind: input.kind,
      amountCents: input.kind === "nota" ? null : amount,
      message: input.message?.trim() || null,
      actorUserId: input.actorUserId,
      createdAt: now,
    });
    await tx.update(schema.propertyOffer).set({
      status,
      currentAmountCents: input.kind === "nota" ? offer.currentAmountCents : amount,
      updatedAt: now,
    }).where(scoped(schema.propertyOffer.organizationId, input.organizationId, eq(schema.propertyOffer.id, offer.id)));
  });
  return { ok: true as const };
}
