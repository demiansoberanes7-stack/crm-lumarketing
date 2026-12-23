import { mine } from "@/server/auth/advisor-scope";
import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { ensureCatalogFichaSchema } from "@/server/catalog/ficha-schema";
import { validateProjectMember } from "@/server/projects/members";
import { ensureRentasSchema } from "./schema";

export type CreateRentalContractInput = {
  organizationId: string;
  actorUserId: string;
  inventoryId?: string | null;
  contactId?: string | null;
  tenantName: string;
  monthlyRent: number;
  deposit?: number;
  currency?: string;
  startDate: string;
  endDate: string;
  paymentDay?: number;
  notes?: string | null;
  assignedUserId?: string | null;
};

const MAX_MONTHS = 120;

function monthsBetween(start: string, end: string): string[] {
  const from = new Date(`${start}T00:00:00.000Z`);
  const to = new Date(`${end}T00:00:00.000Z`);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to < from) {
    throw new Error("El rango de fechas del contrato no es válido");
  }
  const months: string[] = [];
  let cursor = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1));
  const last = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), 1));
  while (cursor <= last && months.length < MAX_MONTHS) {
    months.push(`${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, "0")}`);
    cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1));
  }
  return months;
}

export async function createRentalContract(input: CreateRentalContractInput) {
  await ensureRentasSchema();
  await ensureCatalogFichaSchema();
  const db = getDb();
  if (!input.contactId) throw new Error("Selecciona un cliente o prospecto para vincular el crédito.");
  const [contact] = await db
    .select({ name: schema.contact.name, assignedUserId: schema.contact.assignedUserId })
    .from(schema.contact)
    .where(scoped(schema.contact.organizationId, input.organizationId, eq(schema.contact.id, input.contactId)))
    .limit(1);
  if (!contact) throw new Error("El cliente o prospecto seleccionado no existe en esta organización.");
  const assignedUserId = input.assignedUserId === undefined ? contact.assignedUserId : input.assignedUserId;
  try {
    await validateProjectMember(input.organizationId, assignedUserId);
  } catch {
    throw new Error("El responsable debe pertenecer a este equipo.");
  }
  if (input.inventoryId) {
    const [property] = await db
      .select({ id: schema.catalogProduct.id })
      .from(schema.catalogProduct)
      .where(scoped(
        schema.catalogProduct.organizationId,
        input.organizationId,
        eq(schema.catalogProduct.id, input.inventoryId),
        eq(schema.catalogProduct.tipo, "inmueble")
      ))
      .limit(1);
    if (!property) throw new Error("La propiedad seleccionada no existe en esta organización.");
  }
  const tenantName = contact.name || input.tenantName;
  const months = monthsBetween(input.startDate, input.endDate);
  const id = newId("rentalContract");

  await db.transaction(async (tx) => {
    await tx.insert(schema.rentalContract).values({
      id,
      organizationId: input.organizationId,
      inventoryId: input.inventoryId ?? null,
      contactId: input.contactId ?? null,
      tenantName,
      monthlyRent: input.monthlyRent,
      deposit: input.deposit ?? 0,
      currency: input.currency ?? "MXN",
      startDate: input.startDate,
      endDate: input.endDate,
      paymentDay: input.paymentDay ?? 1,
      status: "vigente",
      notes: input.notes ?? null,
      assignedUserId: assignedUserId ?? null,
      createdBy: input.actorUserId,
    });

    const charges = months.map((month) => {
      const [year, monthIndex] = month.split("-").map(Number);
      const dueDate = new Date(Date.UTC(year ?? 1970, (monthIndex ?? 1) - 1, input.paymentDay ?? 1, 12));
      return {
        id: newId("charge"),
        organizationId: input.organizationId,
        rentalContractId: id,
        contactId: input.contactId ?? null,
        concept: `Renta ${tenantName} · ${month}`,
        totalAmount: input.monthlyRent,
        paidAmount: 0,
        dueDate,
        status: "pendiente",
      };
    });

    if (charges.length > 0) await tx.insert(schema.charge).values(charges);
  });

  return { id };
}

export async function listRentalContracts(organizationId: string, advisorId: string | null = null) {
  await ensureRentasSchema();
  const db = getDb();
  const rows = await db
    .select({
      contract: schema.rentalContract,
      contactName: schema.contact.name,
      propertyName: schema.catalogProduct.name,
      assignedUserName: schema.user.name,
    })
    .from(schema.rentalContract)
    .leftJoin(schema.contact, and(
      eq(schema.contact.id, schema.rentalContract.contactId),
      eq(schema.contact.organizationId, organizationId)
    ))
    .leftJoin(schema.catalogProduct, and(
      eq(schema.catalogProduct.id, schema.rentalContract.inventoryId),
      eq(schema.catalogProduct.organizationId, organizationId)
    ))
    .leftJoin(schema.member, and(
      eq(schema.member.userId, schema.rentalContract.assignedUserId),
      eq(schema.member.organizationId, organizationId)
    ))
    .leftJoin(schema.user, eq(schema.user.id, schema.member.userId))
    .where(scoped(schema.rentalContract.organizationId, organizationId, advisorId ? mine.rental(advisorId) : undefined))
    .orderBy(sql`${schema.rentalContract.createdAt} DESC`);
  return rows.map(({ contract, contactName, propertyName, assignedUserName }) => ({ ...contract, contactName, propertyName, assignedUserName }));
}

export async function listRentalCharges(organizationId: string, advisorId: string | null = null) {
  await ensureRentasSchema();
  return getDb()
    .select()
    .from(schema.charge)
    .where(
      and(
        scoped(schema.charge.organizationId, organizationId),
        sql`${schema.charge.rentalContractId} IS NOT NULL`,
        advisorId
          ? inArray(
              schema.charge.rentalContractId,
              getDb().select({ id: schema.rentalContract.id }).from(schema.rentalContract)
                .where(scoped(schema.rentalContract.organizationId, organizationId, mine.rental(advisorId)))
            )
          : undefined
      )
    )
    .orderBy(sql`${schema.charge.dueDate} DESC`);
}

export async function rentalSummary(
  organizationId: string,
  charges: Awaited<ReturnType<typeof listRentalCharges>> | null = null,
  advisorId: string | null = null
) {
  const [contracts, cobros] = await Promise.all([
    listRentalContracts(organizationId, advisorId),
    charges ? Promise.resolve(charges) : listRentalCharges(organizationId, advisorId),
  ]);
  const charged = cobros.reduce((total, charge) => total + charge.totalAmount, 0);
  const paid = cobros.reduce((total, charge) => total + charge.paidAmount, 0);
  return {
    contratos: contracts.length,
    rentaMensual: contracts.reduce((total, contract) => total + contract.monthlyRent, 0),
    cobrado: paid,
    porCobrar: Math.max(0, charged - paid),
  };
}

export async function createRentalCharge(input: {
  organizationId: string;
  contractId: string | null;
  contactId?: string | null;
  concept: string;
  totalAmount: number;
  dueDate: Date;
}) {
  await ensureRentasSchema();
  let contactId = input.contactId ?? null;
  if (input.contractId) {
    const rows = await getDb()
      .select({ id: schema.rentalContract.id, contactId: schema.rentalContract.contactId })
      .from(schema.rentalContract)
      .where(
        scoped(
          schema.rentalContract.organizationId,
          input.organizationId,
          eq(schema.rentalContract.id, input.contractId)
        )
      )
      .limit(1);
    if (!rows[0]) return { ok: false as const, code: "contract_not_found" };
    contactId = rows[0].contactId;
  } else if (contactId) {
    const [contact] = await getDb()
      .select({ id: schema.contact.id })
      .from(schema.contact)
      .where(scoped(schema.contact.organizationId, input.organizationId, eq(schema.contact.id, contactId)))
      .limit(1);
    if (!contact) return { ok: false as const, code: "contact_not_found" };
  }
  const id = newId("charge");
  await getDb().insert(schema.charge).values({
    id,
    organizationId: input.organizationId,
    rentalContractId: input.contractId,
    contactId,
    concept: input.concept,
    totalAmount: input.totalAmount,
    paidAmount: 0,
    dueDate: input.dueDate,
    status: "pendiente",
  });
  return { ok: true as const, id };
}

export async function getRentalContract(organizationId: string, id: string) {
  await ensureRentasSchema();
  const rows = await getDb()
    .select()
    .from(schema.rentalContract)
    .where(
      and(
        scoped(schema.rentalContract.organizationId, organizationId),
        eq(schema.rentalContract.id, id)
      )
    )
    .limit(1);
  return rows[0] ?? null;
}
