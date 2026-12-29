import { and, eq, gte, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import type { Goals, RealEstateFacts } from "@/lib/real-estate";
import { mine } from "@/server/auth/advisor-scope";
import { readOrganizationMetadata, updateOrganizationMetadata } from "@/server/organization-metadata";

const DAY = 86_400_000;
const KEY = "realEstateGoals";
const cents = z.number().int().positive().max(1e15);
export const goalsSchema = z.object({ teamCents: cents.nullable(), advisors: z.record(z.string().min(1).max(255), cents).refine((value) => Object.keys(value).length <= 500) });

export async function realEstateGoals(organizationId: string): Promise<Goals> {
  const saved = goalsSchema.safeParse((await readOrganizationMetadata(organizationId))?.[KEY]);
  return saved.success ? saved.data : { teamCents: null, advisors: {} };
}

export async function saveRealEstateGoals(organizationId: string, goals: Goals): Promise<void> {
  await updateOrganizationMetadata(organizationId, (metadata) => { metadata[KEY] = goals; });
}

/** `range.from` limita los cierres hacia atrás; la comparación y el pronóstico piden más que el período. */
export async function loadRealEstate(organizationId: string, options: { advisorId: string | null; since: Date; range: { from: Date; to: Date }; money: boolean; today: string; now: Date }): Promise<RealEstateFacts> {
  const { advisorId, since, range, now } = options;
  const { closing, catalogProduct: P, contact, propertyOffer, user, charge, rentalContract, lead, landingStat } = schema;
  const db = getDb();
  const recent = new Date(now.getTime() - 30 * DAY).toISOString().slice(0, 10);
  const owner = sql`coalesce(${closing.advisorUserId}, ${contact.assignedUserId})`;
  const counted = and(isNull(closing.voidedAt), isNull(contact.archivedAt), advisorId ? sql`${owner} = ${advisorId}` : undefined);
  const [properties, closings, [loose], rentals, seekers] = await Promise.all([
    db.select({
      id: P.id, name: P.name, priceCents: P.price, currency: P.currency, estado: P.estado, characteristics: P.caracteristicas, createdAt: P.createdAt,
      assignedUserId: P.assignedUserId,
      lastInterestAt: sql<string | null>`to_char(greatest(
        (select max(o.updated_at) from ${propertyOffer} o where o.organization_id = ${organizationId} and o.property_id = ${P}.id),
        (select max(greatest(l.created_at, l.last_activity_at)) from ${lead} l where l.organization_id = ${organizationId} and l.product_id = ${P}.id)
      ), 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`,
      views: sql<number>`coalesce((select sum(s.views) from ${landingStat} s where s.organization_id = ${organizationId} and s.product_id = ${P}.id and s.day >= ${recent}::date), 0)`.mapWith(Number),
    }).from(P).where(scoped(P.organizationId, organizationId, eq(P.tipo, "inmueble"))),
    db.select({
      id: closing.id, propertyId: P.id, at: closing.closedAt, amountCents: closing.amountCents, currency: closing.currency,
      askingCents: propertyOffer.askingPriceCents, askingCurrency: propertyOffer.currency,
      advisorId: sql<string | null>`${owner}`, advisor: user.name,
    }).from(closing)
      .innerJoin(contact, and(eq(contact.id, closing.contactId), eq(contact.organizationId, organizationId)))
      .innerJoin(P, and(eq(P.id, closing.productId), eq(P.organizationId, organizationId), eq(P.tipo, "inmueble")))
      .leftJoin(propertyOffer, and(eq(propertyOffer.id, closing.offerId), eq(propertyOffer.organizationId, organizationId)))
      .leftJoin(user, sql`${user.id} = ${owner}`)
      .where(scoped(closing.organizationId, organizationId, and(counted, gte(closing.closedAt, since)))),
    db.select({ count: sql<number>`count(*)`.mapWith(Number) }).from(closing)
      .innerJoin(contact, and(eq(contact.id, closing.contactId), eq(contact.organizationId, organizationId)))
      .where(scoped(closing.organizationId, organizationId, and(counted, isNull(closing.productId), isNull(closing.quoteId), gte(closing.closedAt, range.from)))),
    db.select({
      id: rentalContract.id, property: P.name, tenant: rentalContract.tenantName, monthlyCents: rentalContract.monthlyRent, currency: rentalContract.currency, endDate: rentalContract.endDate,
      overdue: sql<boolean>`exists (select 1 from ${charge} c where c.organization_id = ${organizationId} and c.rental_contract_id = ${rentalContract}.id and c.due_date < ${options.today}::date and c.paid_amount < c.total_amount and c.status not in ('cancelado', 'pagado'))`,
    }).from(rentalContract)
      .leftJoin(P, and(eq(P.id, rentalContract.inventoryId), eq(P.organizationId, organizationId)))
      .where(scoped(rentalContract.organizationId, organizationId, and(eq(rentalContract.status, "vigente"), advisorId ? mine.rental(advisorId) : undefined))),
    db.select({ id: contact.id, name: contact.name, ficha: contact.ficha }).from(contact)
      .where(scoped(contact.organizationId, organizationId, and(
        isNull(contact.archivedAt), isNull(contact.closedAt), advisorId ? eq(contact.assignedUserId, advisorId) : undefined,
        sql`(coalesce(${contact.ficha} ->> 'presupuesto', '') <> '' or coalesce(${contact.ficha} ->> 'zona_interes', '') <> '')`,
      ))).orderBy(sql`${contact.createdAt} desc`).limit(200),
  ]);
  const earnings = !options.money || closings.length === 0 ? [] : await db.select({
    closingId: closing.id, currency: charge.currency, totalCents: sql<number>`sum(${charge.totalAmount})`.mapWith(Number), paidCents: sql<number>`sum(${charge.paidAmount})`.mapWith(Number),
  }).from(charge).innerJoin(closing, and(eq(closing.id, charge.closingId), eq(closing.organizationId, organizationId)))
    // La cotización ligada a un cierre es la venta completa, no lo que gana el negocio.
    .where(scoped(charge.organizationId, organizationId, and(isNull(charge.quoteId), ne(charge.status, "cancelado"), gte(closing.closedAt, since)))).groupBy(closing.id, charge.currency);
  const closed = new Set(closings.map((row) => row.propertyId));
  return {
    // Un asesor compara con lo suyo y lo que no tiene asesor, que es lo que ve en el inventario;
    // la propiedad que cerró se queda aunque hoy sea de alguien más.
    properties: properties.filter((row) => !advisorId || !row.assignedUserId || row.assignedUserId === advisorId || closed.has(row.id))
      .map(({ assignedUserId, ...row }) => ({
        ...row, characteristics: row.characteristics ?? {}, createdAt: row.createdAt.getTime(), lastInterestAt: row.lastInterestAt ? Date.parse(row.lastInterestAt) : null,
        available: row.estado === "disponible" && (!advisorId || !assignedUserId || assignedUserId === advisorId),
      })),
    closings: closings.map((row) => ({ ...row, at: row.at.getTime() })),
    earnings, rentals, closingsWithoutProperty: loose?.count ?? 0,
    seekers: seekers.map((row) => ({ ...row, ficha: (row.ficha ?? {}) as Record<string, unknown> })),
  };
}
