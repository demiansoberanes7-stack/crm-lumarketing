import { mine } from "@/server/auth/advisor-scope";
import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { ensureCatalogFichaSchema } from "@/server/catalog/ficha-schema";
import { validateProjectMember } from "@/server/projects/members";
import { partyName } from "@/server/party";
import { ensureRentasSchema } from "./schema";

export type CreateRentalContractInput = {
  organizationId: string;
  actorUserId: string;
  inventoryId?: string | null;
  contactId?: string | null;
  supplierId?: string | null;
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
  if (!input.contactId && !input.supplierId) throw new Error("Selecciona un cliente, prospecto o proveedor para vincular el crédito.");
  const [contact] = input.contactId
    ? await db
        .select({ name: schema.contact.name, assignedUserId: schema.contact.assignedUserId })
        .from(schema.contact)
        .where(scoped(schema.contact.organizationId, input.organizationId, eq(schema.contact.id, input.contactId)))
        .limit(1)
    : await db
        .select({ name: schema.supplier.name, assignedUserId: sql<string | null>`null` })
        .from(schema.supplier)
        .where(scoped(schema.supplier.organizationId, input.organizationId, eq(schema.supplier.id, input.supplierId!)))
        .limit(1);
  if (!contact) throw new Error("El cliente, prospecto o proveedor seleccionado no existe en esta organización.");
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
      supplierId: input.contactId ? null : input.supplierId ?? null,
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
      // Día 31 en un mes corto: se cobra el último día, no se pasa al mes siguiente.
      const lastDay = new Date(Date.UTC(year ?? 1970, monthIndex ?? 1, 0)).getUTCDate();
      const dueDate = new Date(Date.UTC(year ?? 1970, (monthIndex ?? 1) - 1, Math.min(input.paymentDay ?? 1, lastDay), 12));
      return {
        id: newId("charge"),
        organizationId: input.organizationId,
        rentalContractId: id,
        contactId: input.contactId ?? null,
        supplierId: input.contactId ? null : input.supplierId ?? null,
        concept: `Renta ${tenantName} · ${month}`,
        totalAmount: input.monthlyRent,
        currency: input.currency ?? "MXN",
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
      contactName: partyName(),
      propertyName: schema.catalogProduct.name,
      assignedUserName: schema.user.name,
    })
    .from(schema.rentalContract)
    .leftJoin(schema.contact, and(
      eq(schema.contact.id, schema.rentalContract.contactId),
      eq(schema.contact.organizationId, organizationId)
    ))
    .leftJoin(schema.supplier, and(
      eq(schema.supplier.id, schema.rentalContract.supplierId),
      eq(schema.supplier.organizationId, organizationId)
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

/**
 * Todo lo que los clientes deben: las mensualidades de los créditos y también los
 * cobros sin crédito. Estos últimos se guardaban pero la pantalla no los leía,
 * así que un cobro registrado a un cliente «desaparecía».
 */
export async function listReceivableCharges(organizationId: string, advisorId: string | null = null) {
  await ensureRentasSchema();
  const rows = await getDb()
    .select({ charge: schema.charge, contactName: partyName() })
    .from(schema.charge)
    .leftJoin(schema.contact, and(
      eq(schema.contact.id, schema.charge.contactId),
      eq(schema.contact.organizationId, organizationId)
    ))
    .leftJoin(schema.supplier, and(
      eq(schema.supplier.id, schema.charge.supplierId),
      eq(schema.supplier.organizationId, organizationId)
    ))
    .where(
      scoped(
        schema.charge.organizationId,
        organizationId,
        advisorId
          ? or(
              inArray(
                schema.charge.rentalContractId,
                getDb().select({ id: schema.rentalContract.id }).from(schema.rentalContract)
                  .where(scoped(schema.rentalContract.organizationId, organizationId, mine.rental(advisorId)))
              ),
              and(isNull(schema.charge.rentalContractId), mine.contact(advisorId))
            )
          : undefined
      )
    )
    .orderBy(sql`${schema.charge.dueDate} DESC`);
  return rows.map(({ charge, contactName }) => ({ ...charge, contactName }));
}

export async function rentalSummary(
  organizationId: string,
  charges: Awaited<ReturnType<typeof listReceivableCharges>> | null = null,
  advisorId: string | null = null
) {
  const [contracts, cobros] = await Promise.all([
    listRentalContracts(organizationId, advisorId),
    charges ? Promise.resolve(charges) : listReceivableCharges(organizationId, advisorId),
  ]);
  const vigentes = cobros.filter((charge) => charge.status !== "cancelado");
  const currencies = [...new Set(["MXN", ...contracts.map((row) => row.currency), ...vigentes.map((row) => row.currency)])];
  // Un renglón por moneda: los pesos primero, sin sumarlos con lo demás.
  const porMoneda = currencies.map((currency) => {
    const own = vigentes.filter((charge) => charge.currency === currency);
    const charged = own.reduce((total, charge) => total + charge.totalAmount, 0);
    const kept = cobros.reduce((total, charge) => total + (charge.currency === currency && charge.status === "cancelado" ? charge.paidAmount : 0), 0);
    const paid = own.reduce((total, charge) => total + charge.paidAmount, 0);
    return {
      currency,
      rentaMensual: contracts.reduce((total, contract) => total + (contract.currency === currency && contract.status !== "cancelado" ? contract.monthlyRent : 0), 0),
      cobrado: paid + kept,
      porCobrar: Math.max(0, charged - paid),
    };
  });
  const { currency: _main, ...pesos } = porMoneda[0]!;
  void _main;
  return { contratos: contracts.length, ...pesos, porMoneda };
}

/** Deja de cobrarse; lo que ya se cobró sigue en Balance y en la ficha del cliente. */
export async function cancelRentalContract(organizationId: string, id: string): Promise<boolean> {
  return getDb().transaction(async (tx) => {
    const [contract] = await tx.update(schema.rentalContract).set({ status: "cancelado", updatedAt: new Date() })
      .where(scoped(schema.rentalContract.organizationId, organizationId, eq(schema.rentalContract.id, id)))
      .returning({ id: schema.rentalContract.id });
    if (!contract) return false;
    await tx.update(schema.charge).set({ status: "cancelado", updatedAt: new Date() })
      .where(scoped(schema.charge.organizationId, organizationId, and(eq(schema.charge.rentalContractId, id), sql`${schema.charge.status} <> 'pagado'`)));
    return true;
  });
}

export async function createRentalCharge(input: {
  organizationId: string;
  contractId: string | null;
  contactId?: string | null;
  supplierId?: string | null;
  concept: string;
  totalAmount: number;
  dueDate: Date;
  currency?: string;
}) {
  await ensureRentasSchema();
  let contactId = input.contactId ?? null;
  let supplierId = contactId ? null : input.supplierId ?? null;
  let currency = input.currency ?? "MXN";
  if (input.contractId) {
    const rows = await getDb()
      .select({ id: schema.rentalContract.id, contactId: schema.rentalContract.contactId, supplierId: schema.rentalContract.supplierId, currency: schema.rentalContract.currency })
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
    supplierId = rows[0].supplierId;
    currency = rows[0].currency;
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
    supplierId,
    concept: input.concept,
    totalAmount: input.totalAmount,
    currency,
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
