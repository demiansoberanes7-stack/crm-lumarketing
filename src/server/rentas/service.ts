import { and, eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";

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
  const db = getDb();
  const months = monthsBetween(input.startDate, input.endDate);
  const id = newId("rentalContract");

  await db.transaction(async (tx) => {
    await tx.insert(schema.rentalContract).values({
      id,
      organizationId: input.organizationId,
      inventoryId: input.inventoryId ?? null,
      contactId: input.contactId ?? null,
      tenantName: input.tenantName,
      monthlyRent: input.monthlyRent,
      deposit: input.deposit ?? 0,
      currency: input.currency ?? "MXN",
      startDate: input.startDate,
      endDate: input.endDate,
      paymentDay: input.paymentDay ?? 1,
      status: "vigente",
      notes: input.notes ?? null,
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
        concept: `Renta ${input.tenantName} · ${month}`,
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

export async function listRentalContracts(organizationId: string) {
  const db = getDb();
  return db
    .select()
    .from(schema.rentalContract)
    .where(scoped(schema.rentalContract.organizationId, organizationId))
    .orderBy(sql`${schema.rentalContract.createdAt} DESC`);
}

export async function listRentalCharges(organizationId: string) {
  return getDb()
    .select()
    .from(schema.charge)
    .where(
      and(
        scoped(schema.charge.organizationId, organizationId),
        sql`${schema.charge.rentalContractId} IS NOT NULL`
      )
    )
    .orderBy(sql`${schema.charge.dueDate} DESC`);
}

export async function rentalSummary(
  organizationId: string,
  charges: Awaited<ReturnType<typeof listRentalCharges>> | null = null
) {
  const [contracts, cobros] = await Promise.all([
    listRentalContracts(organizationId),
    charges ? Promise.resolve(charges) : listRentalCharges(organizationId),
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
  concept: string;
  totalAmount: number;
  dueDate: Date;
}) {
  if (input.contractId) {
    const rows = await getDb()
      .select({ id: schema.rentalContract.id })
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
  }
  const id = newId("charge");
  await getDb().insert(schema.charge).values({
    id,
    organizationId: input.organizationId,
    rentalContractId: input.contractId,
    concept: input.concept,
    totalAmount: input.totalAmount,
    paidAmount: 0,
    dueDate: input.dueDate,
    status: "pendiente",
  });
  return { ok: true as const, id };
}

export async function getRentalContract(organizationId: string, id: string) {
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
