import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { registerSale } from "@/server/leads/sale";
import { validateProjectMember } from "@/server/projects/members";
import { updateCatalogProduct } from "@/server/catalog/service";
import { publishWebhook } from "@/server/webhooks/dispatcher";

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

export class ClosingError extends Error {
  constructor(readonly status: 404 | 409 | 422, readonly code: string, message: string) {
    super(message);
    this.name = "ClosingError";
  }
}

export type ClosingInput = {
  contactId: string;
  productId?: string | null;
  offerId?: string | null;
  quoteId?: string | null;
  advisorUserId?: string | null;
  amountCents?: number | null;
  currency?: string;
  closedAt?: Date;
  notes?: string | null;
  /** Lo que el negocio va a cobrar por la operación. Crea la cuenta por cobrar. */
  earningCents?: number | null;
  /** Estado en que queda la propiedad; sin él, no se toca. */
  propertyStatus?: "vendido" | "rentado" | null;
};

/** `contact.closed_at` resume el último cierre vigente: lo leen la ficha, el embudo y la salud. */
async function syncContact(tx: Tx, organizationId: string, contactId: string): Promise<void> {
  const [last] = await tx.select({ at: schema.closing.closedAt, by: schema.closing.createdBy }).from(schema.closing)
    .where(scoped(schema.closing.organizationId, organizationId, and(eq(schema.closing.contactId, contactId), isNull(schema.closing.voidedAt))))
    .orderBy(desc(schema.closing.closedAt)).limit(1);
  await tx.update(schema.contact).set({ closedAt: last?.at ?? null, closedBy: last?.by ?? null, updatedAt: new Date() })
    .where(scoped(schema.contact.organizationId, organizationId, eq(schema.contact.id, contactId)));
}

const refresh = async (organizationId: string) => (await import("@/server/dashboard/query")).forgetDashboard(organizationId);

/** La oportunidad activa principal del contacto, si tiene. */
export async function primaryLeadId(db: Tx | ReturnType<typeof getDb>, organizationId: string, contactId: string): Promise<string | null> {
  const [lead] = await db.select({ id: schema.lead.id }).from(schema.lead)
    .where(scoped(schema.lead.organizationId, organizationId, and(eq(schema.lead.contactId, contactId), isNull(schema.lead.archivedAt))))
    .orderBy(desc(schema.lead.isPrimary), desc(schema.lead.createdAt)).limit(1);
  return lead?.id ?? null;
}

export async function createClosing(organizationId: string, actorUserId: string | null, input: ClosingInput): Promise<string> {
  const { closing, contact, propertyOffer, quote, catalogProduct, charge } = schema;
  const id = newId("closing");
  const { chargeId, leadId } = await getDb().transaction(async (tx) => {
    const [person] = await tx.select({ id: contact.id, advisor: contact.assignedUserId }).from(contact)
      .where(scoped(contact.organizationId, organizationId, eq(contact.id, input.contactId))).limit(1).for("update");
    if (!person) throw new ClosingError(404, "contact_not_found", "Cliente no encontrado.");
    const [offer] = input.offerId ? await tx.select().from(propertyOffer).where(scoped(propertyOffer.organizationId, organizationId, eq(propertyOffer.id, input.offerId))).limit(1) : [];
    if (input.offerId && (!offer || offer.contactId !== person.id)) throw new ClosingError(422, "invalid_offer", "La oferta no es de este cliente.");
    if (offer && offer.status !== "aceptada") throw new ClosingError(422, "offer_not_accepted", "Primero acepta la oferta.");
    const [quoted] = input.quoteId ? await tx.select().from(quote).where(scoped(quote.organizationId, organizationId, eq(quote.id, input.quoteId))).limit(1) : [];
    if (input.quoteId && (!quoted || quoted.contactId !== person.id)) throw new ClosingError(422, "invalid_quote", "La cotización no es de este cliente.");
    if (quoted && quoted.status !== "accepted") throw new ClosingError(422, "quote_not_accepted", "Primero acepta la cotización.");
    const productId = input.productId ?? offer?.propertyId ?? null;
    if (offer && productId !== offer.propertyId) throw new ClosingError(422, "invalid_property", "La propiedad no es la de la oferta.");
    const [product] = productId ? await tx.select({ id: catalogProduct.id, name: catalogProduct.name }).from(catalogProduct).where(scoped(catalogProduct.organizationId, organizationId, eq(catalogProduct.id, productId))).limit(1) : [];
    if (productId && !product) throw new ClosingError(422, "invalid_property", "La propiedad ya no está en el inventario.");
    const [repeated] = input.offerId || input.quoteId ? await tx.select({ id: closing.id }).from(closing)
      .where(scoped(closing.organizationId, organizationId, and(isNull(closing.voidedAt), input.offerId ? eq(closing.offerId, input.offerId) : eq(closing.quoteId, input.quoteId!)))).limit(1) : [];
    if (repeated) throw new ClosingError(409, "already_closed", "Esta operación ya tiene su cierre registrado.");
    const advisorUserId = input.advisorUserId === undefined ? offer?.advisorUserId ?? person.advisor : input.advisorUserId;
    try { await validateProjectMember(organizationId, advisorUserId); } catch { throw new ClosingError(422, "invalid_advisor", "El asesor debe pertenecer a este equipo."); }
    const currency = input.currency ?? offer?.currency ?? quoted?.currency ?? "MXN";
    const leadId = offer?.leadId ?? quoted?.leadId ?? await primaryLeadId(tx, organizationId, person.id);
    if (leadId && productId) await tx.update(schema.lead).set({ productId }).where(scoped(schema.lead.organizationId, organizationId, eq(schema.lead.id, leadId)));
    await tx.insert(closing).values({
      id, organizationId, contactId: person.id, leadId,
      productId, offerId: offer?.id ?? null, quoteId: quoted?.id ?? null, advisorUserId: advisorUserId ?? null,
      amountCents: input.amountCents ?? offer?.currentAmountCents ?? quoted?.total ?? null, currency,
      closedAt: input.closedAt ?? new Date(), notes: input.notes?.trim() || null, createdBy: actorUserId,
    });
    await syncContact(tx, organizationId, person.id);
    // La cotización aceptada ya creó su cobro: se liga, no se duplica.
    if (quoted) await tx.update(charge).set({ closingId: id, updatedAt: new Date() }).where(scoped(charge.organizationId, organizationId, eq(charge.quoteId, quoted.id)));
    if (!input.earningCents || quoted) return { chargeId: null, leadId };
    const newCharge = newId("charge");
    await tx.insert(charge).values({
      id: newCharge, organizationId, contactId: person.id, closingId: id, currency,
      concept: `Cierre${product ? ` · ${product.name}` : ""}`.slice(0, 255), totalAmount: input.earningCents, paidAmount: 0, status: "pendiente",
    });
    return { chargeId: newCharge, leadId };
  });
  const productId = input.productId ?? (input.offerId ? (await getClosing(organizationId, id))?.productId : null);
  if (input.propertyStatus && productId) await updateCatalogProduct({ organizationId, actorUserId: actorUserId ?? undefined, productId, estado: input.propertyStatus });
  // Un cierre es una venta: su oportunidad pasa a Ganado por la misma puerta que una cotización aceptada.
  if (leadId) await registerSale({ organizationId, contactId: input.contactId, leadId, actorUserId, occurredAt: input.closedAt });
  publishWebhook(organizationId, "closing.created", { closingId: id, contactId: input.contactId, ...(chargeId ? { chargeId } : {}) });
  await refresh(organizationId);
  return id;
}

export async function getClosing(organizationId: string, id: string) {
  const [row] = await getDb().select().from(schema.closing).where(scoped(schema.closing.organizationId, organizationId, eq(schema.closing.id, id))).limit(1);
  return row ?? null;
}

/** Cierres vigentes de un cliente, con lo que ya se cobró de cada uno. */
export async function listClosings(organizationId: string, contactId: string) {
  const { closing, catalogProduct, charge, user } = schema;
  const db = getDb();
  const rows = await db.select({ row: closing, property: catalogProduct.name, advisor: user.name }).from(closing)
    .leftJoin(catalogProduct, and(eq(catalogProduct.id, closing.productId), eq(catalogProduct.organizationId, organizationId)))
    .leftJoin(user, eq(user.id, closing.advisorUserId))
    .where(scoped(closing.organizationId, organizationId, and(eq(closing.contactId, contactId), isNull(closing.voidedAt))))
    .orderBy(desc(closing.closedAt), desc(closing.id));
  const money = rows.length === 0 ? [] : await db.select({ id: charge.closingId, total: sql<number>`sum(${charge.totalAmount})`.mapWith(Number), paid: sql<number>`sum(${charge.paidAmount})`.mapWith(Number) }).from(charge)
    .where(scoped(charge.organizationId, organizationId, and(inArray(charge.closingId, rows.map(({ row }) => row.id)), sql`${charge.status} <> 'cancelado'`))).groupBy(charge.closingId);
  return rows.map(({ row, property, advisor }) => {
    const own = money.find((item) => item.id === row.id);
    return {
      id: row.id, propertyName: property, advisorName: advisor, amountCents: row.amountCents, currency: row.currency, notes: row.notes,
      closedAt: row.closedAt.toISOString(), offerId: row.offerId, quoteId: row.quoteId, earningCents: own?.total ?? 0, collectedCents: own?.paid ?? 0,
    };
  });
}
export type ClosingItem = Awaited<ReturnType<typeof listClosings>>[number];

/** Quitar un cierre lo anula: deja de contar, pero queda quién lo registró. Lo cobrado no se toca. */
export async function voidClosing(organizationId: string, actorUserId: string | null, id: string): Promise<boolean> {
  const done = await getDb().transaction(async (tx) => {
    const [row] = await tx.update(schema.closing).set({ voidedAt: new Date(), voidedBy: actorUserId, updatedAt: new Date() })
      .where(scoped(schema.closing.organizationId, organizationId, and(eq(schema.closing.id, id), isNull(schema.closing.voidedAt)))).returning({ contactId: schema.closing.contactId });
    if (!row) return false;
    // El cobro que nadie ha pagado deja de deberse; uno con abonos se queda para decidirlo aparte.
    await tx.update(schema.charge).set({ status: "cancelado", updatedAt: new Date() })
      .where(scoped(schema.charge.organizationId, organizationId, and(eq(schema.charge.closingId, id), isNull(schema.charge.quoteId), eq(schema.charge.paidAmount, 0))));
    await syncContact(tx, organizationId, row.contactId);
    return true;
  });
  if (done) await refresh(organizationId);
  return done;
}

/** Marcar o quitar desde la ficha por API: sin datos de la operación, o todos los vigentes a la vez. */
export async function setContactClosed(organizationId: string, actorUserId: string | null, contactId: string, closed: boolean): Promise<void> {
  const current = await listClosings(organizationId, contactId);
  if (closed && current.length === 0) await createClosing(organizationId, actorUserId, { contactId });
  if (closed) return;
  for (const item of current) await voidClosing(organizationId, actorUserId, item.id);
  // Marcado por una cotización aceptada, sin cierre propio: solo se quita la marca.
  if (current.length === 0) {
    await getDb().update(schema.contact).set({ closedAt: null, closedBy: null, updatedAt: new Date() }).where(scoped(schema.contact.organizationId, organizationId, eq(schema.contact.id, contactId)));
    await refresh(organizationId);
  }
}
