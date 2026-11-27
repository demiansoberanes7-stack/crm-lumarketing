import { and, desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { normalizarRol, type SesionAutorizacion } from "@/server/permisos/policy";
import { validateListingTransition, type ListingStatus } from "@/server/propiedades/transitions";
import { calculateMidMonthRentAdjustment, periodKeyFromDate } from "./proration";

export type RentalContractDto = {
  id: string;
  propertyId: string;
  listingId: string | null;
  tenantContactId: string | null;
  tenantName: string;
  tenantPhone: string | null;
  tenantEmail: string | null;
  advisorUserId: string | null;
  monthlyRentCents: number;
  depositCents: number;
  currency: "MXN" | "USD";
  paymentDay: number;
  startDate: string;
  endDate: string;
  status: string;
  notes: string | null;
  createdAt: string;
};

export type RentalChargeDto = {
  id: string;
  contractId: string;
  periodKey: string;
  kind: "mensual" | "ajuste";
  idempotencyKey: string;
  amountCents: number;
  currency: "MXN" | "USD";
  dueDate: string;
  status: "pendiente" | "pagado" | "atrasado";
  prorationDays: number | null;
  prorationTotalDays: number | null;
  baseMonthlyCents: number | null;
  notes: string | null;
  createdAt: string;
};

export async function listRentalContracts(
  organizationId: string,
  session: SesionAutorizacion
): Promise<RentalContractDto[]> {
  const rol = normalizarRol(session.role);
  if (!rol) return [];
  const db = getDb();
  const whereClause =
    rol === "asesor"
      ? and(
          scoped(schema.rentalContract.organizationId, organizationId),
          eq(schema.rentalContract.advisorUserId, session.userId)
        )
      : scoped(schema.rentalContract.organizationId, organizationId);

  const rows = await db
    .select()
    .from(schema.rentalContract)
    .where(whereClause)
    .orderBy(desc(schema.rentalContract.createdAt));

  return rows.map((r) => ({
    id: r.id,
    propertyId: r.propertyId,
    listingId: r.listingId,
    tenantContactId: r.tenantContactId,
    tenantName: r.tenantName,
    tenantPhone: r.tenantPhone,
    tenantEmail: r.tenantEmail,
    advisorUserId: r.advisorUserId,
    monthlyRentCents: Number(r.monthlyRentCents),
    depositCents: Number(r.depositCents),
    currency: r.currency as "MXN" | "USD",
    paymentDay: r.paymentDay,
    startDate: r.startDate.toISOString(),
    endDate: r.endDate.toISOString(),
    status: r.status,
    notes: r.notes,
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function listRentalCharges(
  organizationId: string,
  session: SesionAutorizacion,
  contractId?: string
): Promise<RentalChargeDto[]> {
  const rol = normalizarRol(session.role);
  if (!rol) return [];
  const db = getDb();

  const baseWhere = contractId
    ? and(
        scoped(schema.rentalCharge.organizationId, organizationId),
        eq(schema.rentalCharge.contractId, contractId)
      )
    : scoped(schema.rentalCharge.organizationId, organizationId);

  const rows = await db
    .select({
      charge: schema.rentalCharge,
      advisorUserId: schema.rentalContract.advisorUserId,
    })
    .from(schema.rentalCharge)
    .innerJoin(
      schema.rentalContract,
      and(
        eq(schema.rentalContract.organizationId, schema.rentalCharge.organizationId),
        eq(schema.rentalContract.id, schema.rentalCharge.contractId)
      )
    )
    .where(baseWhere)
    .orderBy(desc(schema.rentalCharge.dueDate));

  const now = Date.now();
  return rows
    .filter((row) => rol === "administrador" || row.advisorUserId === session.userId)
    .map(({ charge: c }) => {
      const computedStatus =
        c.status === "pendiente" && c.dueDate.getTime() < now ? "atrasado" : c.status;
      return {
        id: c.id,
        contractId: c.contractId,
        periodKey: c.periodKey,
        kind: c.kind as "mensual" | "ajuste",
        idempotencyKey: c.idempotencyKey,
        amountCents: Number(c.amountCents),
        currency: c.currency as "MXN" | "USD",
        dueDate: c.dueDate.toISOString(),
        status: computedStatus as "pendiente" | "pagado" | "atrasado",
        prorationDays: c.prorationDays,
        prorationTotalDays: c.prorationTotalDays,
        baseMonthlyCents: c.baseMonthlyCents ? Number(c.baseMonthlyCents) : null,
        notes: c.notes,
        createdAt: c.createdAt.toISOString(),
      };
    });
}

export async function createRentalContract(
  organizationId: string,
  actorUserId: string,
  input: {
    propertyId: string;
    listingId?: string | null;
    tenantContactId?: string | null;
    tenantName: string;
    tenantPhone?: string | null;
    tenantEmail?: string | null;
    advisorUserId?: string | null;
    monthlyRentCents: number;
    depositCents?: number;
    currency: "MXN" | "USD";
    paymentDay: number;
    startDate: Date;
    endDate: Date;
    notes?: string | null;
    activateListing?: boolean;
  }
): Promise<{ contractId: string; initialChargeId: string }> {
  const db = getDb();
  return db.transaction(async (tx) => {
    const contractId = newId("rentalContract");
    await tx.insert(schema.rentalContract).values({
      id: contractId,
      organizationId,
      propertyId: input.propertyId,
      listingId: input.listingId ?? null,
      tenantContactId: input.tenantContactId ?? null,
      tenantName: input.tenantName.trim(),
      tenantPhone: input.tenantPhone ?? null,
      tenantEmail: input.tenantEmail ?? null,
      advisorUserId: input.advisorUserId ?? actorUserId,
      monthlyRentCents: input.monthlyRentCents,
      depositCents: input.depositCents ?? 0,
      currency: input.currency,
      paymentDay: input.paymentDay,
      startDate: input.startDate,
      endDate: input.endDate,
      status: "vigente",
      notes: input.notes ?? null,
      createdBy: actorUserId,
    });

    // Activación atómica de publicación de renta → 'rentada'
    if (input.listingId && input.activateListing !== false) {
      const [listing] = await tx
        .select()
        .from(schema.propertyListing)
        .where(
          and(
            scoped(schema.propertyListing.organizationId, organizationId),
            eq(schema.propertyListing.id, input.listingId),
            eq(schema.propertyListing.propertyId, input.propertyId)
          )
        )
        .limit(1);

      if (listing && listing.operation === "renta") {
        const check = validateListingTransition({
          from: listing.status as ListingStatus,
          to: "rentada",
          operation: "renta",
          contractActivated: true,
        });
        if (check.ok) {
          await tx
            .update(schema.propertyListing)
            .set({ status: "rentada", updatedAt: new Date() })
            .where(
              and(
                scoped(schema.propertyListing.organizationId, organizationId),
                eq(schema.propertyListing.id, listing.id)
              )
            );
          await tx.insert(schema.propertyListingEvent).values({
            id: newId("propertyListingEvent"),
            organizationId,
            propertyListingId: listing.id,
            fromStatus: listing.status,
            toStatus: "rentada",
            actorUserId,
            reason: `Contrato de arrendamiento ${contractId} activado`,
          });
        }
      }
    }

    // Primer cobro mensual idempotente
    const periodKey = periodKeyFromDate(input.startDate);
    const initialChargeId = newId("rentalCharge");
    const dueDate = new Date(
      Date.UTC(input.startDate.getUTCFullYear(), input.startDate.getUTCMonth(), input.paymentDay)
    );
    await tx.insert(schema.rentalCharge).values({
      id: initialChargeId,
      organizationId,
      contractId,
      periodKey,
      kind: "mensual",
      idempotencyKey: `mensual:${periodKey}`,
      amountCents: input.monthlyRentCents,
      currency: input.currency,
      dueDate,
      status: "pendiente",
      baseMonthlyCents: input.monthlyRentCents,
      notes: `Renta mensual ${periodKey}`,
    });

    return { contractId, initialChargeId };
  });
}

export async function generateMonthlyCharge(
  organizationId: string,
  contractId: string,
  periodKey: string
): Promise<{ created: boolean; chargeId: string | null }> {
  const db = getDb();
  const [contract] = await db
    .select()
    .from(schema.rentalContract)
    .where(
      and(
        scoped(schema.rentalContract.organizationId, organizationId),
        eq(schema.rentalContract.id, contractId)
      )
    )
    .limit(1);
  if (!contract) return { created: false, chargeId: null };

  const [yStr, mStr] = periodKey.split("-");
  const year = Number(yStr);
  const month = Number(mStr) - 1;
  const dueDate = new Date(Date.UTC(year, month, contract.paymentDay));
  const idempotencyKey = `mensual:${periodKey}`;
  const chargeId = newId("rentalCharge");

  const inserted = await db
    .insert(schema.rentalCharge)
    .values({
      id: chargeId,
      organizationId,
      contractId,
      periodKey,
      kind: "mensual",
      idempotencyKey,
      amountCents: Number(contract.monthlyRentCents),
      currency: contract.currency,
      dueDate,
      status: "pendiente",
      baseMonthlyCents: Number(contract.monthlyRentCents),
      notes: `Renta mensual ${periodKey}`,
    })
    .onConflictDoNothing()
    .returning({ id: schema.rentalCharge.id });

  return {
    created: inserted.length > 0,
    chargeId: inserted[0]?.id ?? null,
  };
}

export async function changeContractRentWithProration(
  organizationId: string,
  contractId: string,
  newMonthlyCents: number,
  effectiveDate: Date
): Promise<{ updated: boolean; adjustmentChargeId: string | null; adjustmentCents: number }> {
  const db = getDb();
  return db.transaction(async (tx) => {
    const [contract] = await tx
      .select()
      .from(schema.rentalContract)
      .where(
        and(
          scoped(schema.rentalContract.organizationId, organizationId),
          eq(schema.rentalContract.id, contractId)
        )
      )
      .limit(1);
    if (!contract) return { updated: false, adjustmentChargeId: null, adjustmentCents: 0 };

    const oldMonthlyCents = Number(contract.monthlyRentCents);
    const proration = calculateMidMonthRentAdjustment({
      oldMonthlyCents,
      newMonthlyCents,
      effectiveDate,
    });

    await tx
      .update(schema.rentalContract)
      .set({ monthlyRentCents: newMonthlyCents, updatedAt: new Date() })
      .where(
        and(
          scoped(schema.rentalContract.organizationId, organizationId),
          eq(schema.rentalContract.id, contractId)
        )
      );

    let adjustmentChargeId: string | null = null;
    if (proration.adjustmentCents !== 0) {
      const id = newId("rentalCharge");
      const inserted = await tx
        .insert(schema.rentalCharge)
        .values({
          id,
          organizationId,
          contractId,
          periodKey: proration.periodKey,
          kind: "ajuste",
          idempotencyKey: proration.idempotencyKey,
          amountCents: proration.adjustmentCents,
          currency: contract.currency,
          dueDate: effectiveDate,
          status: "pendiente",
          prorationDays: proration.remainingDays,
          prorationTotalDays: proration.totalDaysInMonth,
          baseMonthlyCents: newMonthlyCents,
          notes: `Ajuste prorrateado (${proration.remainingDays}/${proration.totalDaysInMonth} días desde ${proration.effectiveDateIso})`,
        })
        .onConflictDoNothing()
        .returning({ id: schema.rentalCharge.id });
      adjustmentChargeId = inserted[0]?.id ?? null;
    }

    return {
      updated: true,
      adjustmentChargeId,
      adjustmentCents: proration.adjustmentCents,
    };
  });
}

export async function recordChargePayment(
  organizationId: string,
  actorUserId: string,
  chargeId: string,
  input: { amountCents?: number; method?: string; reference?: string | null }
): Promise<{ ok: boolean; paymentId?: string }> {
  const db = getDb();
  return db.transaction(async (tx) => {
    const [charge] = await tx
      .select()
      .from(schema.rentalCharge)
      .where(
        and(
          scoped(schema.rentalCharge.organizationId, organizationId),
          eq(schema.rentalCharge.id, chargeId)
        )
      )
      .limit(1);
    if (!charge) return { ok: false };

    const paymentId = newId("rentalPayment");
    const amountCents = input.amountCents ?? Math.max(1, Number(charge.amountCents));
    await tx.insert(schema.rentalPayment).values({
      id: paymentId,
      organizationId,
      chargeId: charge.id,
      contractId: charge.contractId,
      amountCents,
      currency: charge.currency,
      method: input.method ?? "spei",
      reference: input.reference ?? null,
      recordedBy: actorUserId,
    });

    await tx
      .update(schema.rentalCharge)
      .set({ status: "pagado", updatedAt: new Date() })
      .where(
        and(
          scoped(schema.rentalCharge.organizationId, organizationId),
          eq(schema.rentalCharge.id, charge.id)
        )
      );

    return { ok: true, paymentId };
  });
}
