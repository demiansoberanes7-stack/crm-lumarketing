import {
  and,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lte,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { normalizarRol, type SesionAutorizacion } from "@/server/permisos/policy";
import { validateListingTransition, type ListingStatus } from "@/server/propiedades/transitions";
import {
  ACTIVE_CONTRACT_STATUSES,
  RentalError,
  addUtcDays,
  assertNonNegativeMoney,
  assertPositiveMoney,
  businessDateString,
  calculateMonthlyRentCharge,
  chargeDueDate,
  isPaymentMethod,
  parseBusinessDate,
  parsePeriodKey,
  periodKeyFromDate,
  utcDate,
  type ChargeKind,
  type ChargeStatus,
  type PaymentMethod,
  type RentalCurrency,
} from "./domain";
import { calculateMidMonthRentAdjustment } from "./proration";

type RentalDb = ReturnType<typeof getDb>;
type RentalTx = Parameters<Parameters<RentalDb["transaction"]>[0]>[0];
type RentalQuery = RentalDb | RentalTx;
type ContractRow = typeof schema.rentalContract.$inferSelect;
type ChargeRow = typeof schema.rentalCharge.$inferSelect;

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
  currency: RentalCurrency;
  paymentDay: number;
  startDate: string;
  endDate: string;
  status: string;
  notes: string | null;
  renewedFromContractId: string | null;
  terminatedOn: string | null;
  createdAt: string;
};

export type RentalChargeDto = {
  id: string;
  contractId: string;
  periodKey: string;
  kind: ChargeKind;
  idempotencyKey: string;
  amountCents: number;
  currency: RentalCurrency;
  dueDate: string;
  status: ChargeStatus;
  paidCents: number;
  appliedCents: number;
  usedCreditCents: number;
  refundedCents: number;
  balanceCents: number;
  availableCreditCents: number;
  depositHeldCents: number;
  prorationDays: number | null;
  prorationTotalDays: number | null;
  baseMonthlyCents: number | null;
  notes: string | null;
  createdAt: string;
};

export type RentalPaymentDto = {
  id: string;
  chargeId: string;
  contractId: string;
  amountCents: number;
  currency: RentalCurrency;
  method: string;
  reference: string | null;
  paidAt: string;
  recordedBy: string | null;
};

export type RentalContractEventDto = {
  id: string;
  contractId: string;
  eventType: string;
  effectiveDate: string | null;
  payload: Record<string, unknown>;
  actorUserId: string | null;
  createdAt: string;
};

export type RentalChargeApplicationDto = {
  id: string;
  sourceChargeId: string;
  targetChargeId: string;
  amountCents: number;
  currency: RentalCurrency;
  createdAt: string;
};

export type RentalRefundDto = {
  id: string;
  chargeId: string;
  amountCents: number;
  currency: RentalCurrency;
  method: string;
  reference: string | null;
  reason: string;
  createdAt: string;
};

export type RentalContractDetailDto = {
  contract: RentalContractDto;
  charges: RentalChargeDto[];
  payments: RentalPaymentDto[];
  events: RentalContractEventDto[];
  applications: RentalChargeApplicationDto[];
  refunds: RentalRefundDto[];
};

function requireRole(session: SesionAutorizacion, adminOnly = false): "administrador" | "asesor" {
  const role = normalizarRol(session.role);
  if (!role || (adminOnly && role !== "administrador")) {
    throw new RentalError(403, "forbidden", adminOnly ? "Solo administrador puede realizar esta operación" : "Sin permiso");
  }
  return role;
}

function computedContractStatus(contract: ContractRow, now = new Date()): string {
  if (contract.status !== "vigente") return contract.status;
  const end = contract.endDate.getTime();
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  if (end < today) return "vencido";
  if (end - today <= 30 * 86_400_000) return "por_vencer";
  return "vigente";
}

function toContractDto(contract: ContractRow, now = new Date()): RentalContractDto {
  return {
    id: contract.id,
    propertyId: contract.propertyId,
    listingId: contract.listingId,
    tenantContactId: contract.tenantContactId,
    tenantName: contract.tenantName,
    tenantPhone: contract.tenantPhone,
    tenantEmail: contract.tenantEmail,
    advisorUserId: contract.advisorUserId,
    monthlyRentCents: Number(contract.monthlyRentCents),
    depositCents: Number(contract.depositCents),
    currency: contract.currency as RentalCurrency,
    paymentDay: contract.paymentDay,
    startDate: contract.startDate.toISOString(),
    endDate: contract.endDate.toISOString(),
    status: computedContractStatus(contract, now),
    notes: contract.notes,
    renewedFromContractId: contract.renewedFromContractId,
    terminatedOn: contract.terminatedOn?.toISOString() ?? null,
    createdAt: contract.createdAt.toISOString(),
  };
}

function toPaymentDto(payment: typeof schema.rentalPayment.$inferSelect): RentalPaymentDto {
  return {
    id: payment.id,
    chargeId: payment.chargeId,
    contractId: payment.contractId,
    amountCents: Number(payment.amountCents),
    currency: payment.currency as RentalCurrency,
    method: payment.method,
    reference: payment.reference,
    paidAt: payment.paidAt.toISOString(),
    recordedBy: payment.recordedBy,
  };
}

export function calculateChargeBalance(input: {
  amountCents: number;
  paidCents: number;
  incomingAppliedCents: number;
  outgoingAppliedCents: number;
}): number {
  if (input.amountCents < 0) {
    return input.amountCents + input.outgoingAppliedCents;
  }
  return input.amountCents - input.paidCents - input.incomingAppliedCents;
}

export function computeChargeStatus(input: {
  storedStatus: string;
  kind: ChargeKind;
  amountCents: number;
  dueDate: Date;
  balanceCents: number;
  paidCents: number;
  incomingAppliedCents: number;
  outgoingAppliedCents: number;
  refundedCents: number;
  now?: Date;
}): ChargeStatus {
  if (input.storedStatus === "cancelado") return "cancelado";
  if (input.amountCents < 0) return input.balanceCents === 0 ? "aplicado" : "credito";
  if (input.kind === "deposito" && input.paidCents > 0) {
    const disposed = input.refundedCents + input.outgoingAppliedCents;
    if (disposed >= input.paidCents) return input.outgoingAppliedCents > 0 ? "aplicado" : "reembolsado";
    if (disposed > 0) return "parcial";
  }
  if (input.balanceCents <= 0) return "pagado";
  const settled = input.paidCents + input.incomingAppliedCents;
  if (settled > 0) return "parcial";
  const now = input.now ?? new Date();
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return input.dueDate.getTime() < today ? "atrasado" : "pendiente";
}

async function accessibleContract(
  query: RentalQuery,
  organizationId: string,
  session: SesionAutorizacion,
  contractId: string,
  lock = false
): Promise<ContractRow> {
  const role = requireRole(session);
  const condition = scoped(schema.rentalContract.organizationId, organizationId, eq(schema.rentalContract.id, contractId));
  const rows = lock
    ? await query.select().from(schema.rentalContract).where(condition).limit(1).for("update")
    : await query.select().from(schema.rentalContract).where(condition).limit(1);
  const [contract] = rows;
  if (!contract || (role === "asesor" && contract.advisorUserId !== session.userId)) {
    throw new RentalError(404, "not_found", "Contrato no encontrado");
  }
  return contract;
}

async function assertMembership(
  tx: RentalTx,
  organizationId: string,
  userId: string
): Promise<void> {
  const [membership] = await tx
    .select({ userId: schema.member.userId })
    .from(schema.member)
    .where(and(
      eq(schema.member.organizationId, organizationId),
      eq(schema.member.userId, userId),
      isNull(schema.member.suspendedAt),
    ))
    .limit(1);
  if (!membership) throw new RentalError(422, "invalid_advisor", "El asesor no pertenece a esta organización o está suspendido");
}

async function lockProperty(
  tx: RentalTx,
  organizationId: string,
  propertyId: string
): Promise<void> {
  const [property] = await tx
    .select({ id: schema.property.id })
    .from(schema.property)
    .where(scoped(schema.property.organizationId, organizationId, and(
      eq(schema.property.id, propertyId),
      sql`${schema.property.archivedAt} is null`
    )))
    .limit(1)
    .for("update");
  if (!property) throw new RentalError(404, "not_found", "Propiedad no encontrada");
}

async function assertNoOverlappingContract(
  tx: RentalTx,
  organizationId: string,
  propertyId: string,
  startDate: Date,
  endDate: Date,
  excludeContractId?: string
): Promise<void> {
  const conditions: SQL[] = [
    eq(schema.rentalContract.propertyId, propertyId),
    inArray(schema.rentalContract.status, [...ACTIVE_CONTRACT_STATUSES]),
    lte(schema.rentalContract.startDate, endDate),
    gte(schema.rentalContract.endDate, startDate),
  ];
  if (excludeContractId) conditions.push(sql`${schema.rentalContract.id} <> ${excludeContractId}`);
  const [overlap] = await tx
    .select({ id: schema.rentalContract.id })
    .from(schema.rentalContract)
    .where(scoped(schema.rentalContract.organizationId, organizationId, and(...conditions)))
    .limit(1);
  if (overlap) throw new RentalError(409, "contract_overlap", "La propiedad ya tiene un contrato activo en esas fechas");
}

async function validateListingForContract(
  tx: RentalTx,
  organizationId: string,
  propertyId: string,
  listingId: string | null,
  activateListing: boolean
): Promise<{ id: string; status: string; operation: string } | null> {
  if (!listingId) return null;
  const [listing] = await tx
    .select({ id: schema.propertyListing.id, status: schema.propertyListing.status, operation: schema.propertyListing.operation })
    .from(schema.propertyListing)
    .where(scoped(schema.propertyListing.organizationId, organizationId, and(
      eq(schema.propertyListing.id, listingId),
      eq(schema.propertyListing.propertyId, propertyId)
    )))
    .limit(1);
  if (!listing) throw new RentalError(404, "not_found", "Publicación no encontrada para esta propiedad");
  if (listing.operation !== "renta") throw new RentalError(422, "invalid_listing", "La publicación debe ser de renta");
  if (activateListing) {
    const transition = validateListingTransition({
      from: listing.status as ListingStatus,
      to: "rentada",
      operation: "renta",
      contractActivated: true,
    });
    if (!transition.ok) throw new RentalError(409, "invalid_listing_transition", "La publicación no puede marcarse como rentada");
  }
  return listing;
}

async function insertMonthlyCharge(
  tx: RentalTx,
  organizationId: string,
  contract: Pick<ContractRow, "id" | "monthlyRentCents" | "currency" | "paymentDay" | "startDate" | "endDate">,
  periodKey: string,
  monthlyRentCents = Number(contract.monthlyRentCents)
): Promise<{ created: boolean; chargeId: string | null; amountCents: number | null }> {
  const { year, monthIndex0 } = parsePeriodKey(periodKey);
  const coverage = calculateMonthlyRentCharge({
    monthlyRentCents,
    paymentDay: contract.paymentDay,
    startDate: contract.startDate,
    endDate: contract.endDate,
    year,
    monthIndex0,
  });
  if (!coverage) throw new RentalError(422, "outside_contract", "El periodo no está cubierto por el contrato");
  const chargeId = newId("rentalCharge");
  const inserted = await tx
    .insert(schema.rentalCharge)
    .values({
      id: chargeId,
      organizationId,
      contractId: contract.id,
      periodKey,
      kind: "mensual",
      idempotencyKey: `mensual:${periodKey}`,
      amountCents: Math.max(1, coverage.amountCents),
      currency: contract.currency,
      dueDate: coverage.dueDate,
      status: "pendiente",
      prorationDays: coverage.coveredDays,
      prorationTotalDays: coverage.totalDaysInMonth,
      baseMonthlyCents: monthlyRentCents,
      notes: `Renta ${periodKey} (${coverage.coveredDays}/${coverage.totalDaysInMonth} días)`,
    })
    .onConflictDoNothing()
    .returning({ id: schema.rentalCharge.id });
  return {
    created: inserted.length > 0,
    chargeId: inserted[0]?.id ?? null,
    amountCents: Math.max(1, coverage.amountCents),
  };
}

async function chargeFinancials(
  query: RentalQuery,
  organizationId: string,
  charges: ChargeRow[]
): Promise<Map<string, { paid: number; incoming: number; outgoing: number; refunded: number }>> {
  const result = new Map<string, { paid: number; incoming: number; outgoing: number; refunded: number }>();
  for (const charge of charges) result.set(charge.id, { paid: 0, incoming: 0, outgoing: 0, refunded: 0 });
  if (charges.length === 0) return result;
  const ids = charges.map((charge) => charge.id);

  const [payments, applications, refunds] = await Promise.all([
    query.select({ chargeId: schema.rentalPayment.chargeId, amount: sql<number>`sum(${schema.rentalPayment.amountCents})::bigint` })
      .from(schema.rentalPayment)
      .where(scoped(schema.rentalPayment.organizationId, organizationId, inArray(schema.rentalPayment.chargeId, ids)))
      .groupBy(schema.rentalPayment.chargeId),
    query.select()
      .from(schema.rentalChargeApplication)
      .where(scoped(schema.rentalChargeApplication.organizationId, organizationId, or(
        inArray(schema.rentalChargeApplication.sourceChargeId, ids),
        inArray(schema.rentalChargeApplication.targetChargeId, ids)
      ))),
    query.select({ chargeId: schema.rentalRefund.chargeId, amount: sql<number>`sum(${schema.rentalRefund.amountCents})::bigint` })
      .from(schema.rentalRefund)
      .where(scoped(schema.rentalRefund.organizationId, organizationId, inArray(schema.rentalRefund.chargeId, ids)))
      .groupBy(schema.rentalRefund.chargeId),
  ]);

  for (const payment of payments) {
    const current = result.get(payment.chargeId);
    if (current) current.paid = Number(payment.amount);
  }
  for (const application of applications) {
    const source = result.get(application.sourceChargeId);
    const target = result.get(application.targetChargeId);
    if (source) source.outgoing += Number(application.amountCents);
    if (target) target.incoming += Number(application.amountCents);
  }
  for (const refund of refunds) {
    const current = result.get(refund.chargeId);
    if (current) current.refunded = Number(refund.amount);
  }
  return result;
}

function toChargeDto(
  charge: ChargeRow,
  financial: { paid: number; incoming: number; outgoing: number; refunded: number },
  now = new Date()
): RentalChargeDto {
  const amountCents = Number(charge.amountCents);
  const balanceCents = calculateChargeBalance({
    amountCents,
    paidCents: financial.paid,
    incomingAppliedCents: financial.incoming,
    outgoingAppliedCents: financial.outgoing,
  });
  const status = computeChargeStatus({
    storedStatus: charge.status,
    kind: charge.kind as ChargeKind,
    amountCents,
    dueDate: charge.dueDate,
    balanceCents,
    paidCents: financial.paid,
    incomingAppliedCents: financial.incoming,
    outgoingAppliedCents: financial.outgoing,
    refundedCents: financial.refunded,
    now,
  });
  return {
    id: charge.id,
    contractId: charge.contractId,
    periodKey: charge.periodKey,
    kind: charge.kind as ChargeKind,
    idempotencyKey: charge.idempotencyKey,
    amountCents,
    currency: charge.currency as RentalCurrency,
    dueDate: charge.dueDate.toISOString(),
    status,
    paidCents: financial.paid,
    appliedCents: financial.incoming,
    usedCreditCents: financial.outgoing,
    refundedCents: financial.refunded,
    balanceCents,
    availableCreditCents: amountCents < 0 ? Math.max(0, -balanceCents) : 0,
    depositHeldCents: charge.kind === "deposito"
      ? Math.max(0, financial.paid - financial.refunded - financial.outgoing)
      : 0,
    prorationDays: charge.prorationDays,
    prorationTotalDays: charge.prorationTotalDays,
    baseMonthlyCents: charge.baseMonthlyCents === null ? null : Number(charge.baseMonthlyCents),
    notes: charge.notes,
    createdAt: charge.createdAt.toISOString(),
  };
}

export async function listRentalContracts(
  organizationId: string,
  session: SesionAutorizacion
): Promise<RentalContractDto[]> {
  const role = requireRole(session);
  const db = getDb();
  const rows = await db.select().from(schema.rentalContract)
    .where(role === "asesor"
      ? scoped(schema.rentalContract.organizationId, organizationId, eq(schema.rentalContract.advisorUserId, session.userId))
      : scoped(schema.rentalContract.organizationId, organizationId))
    .orderBy(desc(schema.rentalContract.createdAt));
  return rows.map((row) => toContractDto(row));
}

export async function listRentalCharges(
  organizationId: string,
  session: SesionAutorizacion,
  contractId?: string
): Promise<RentalChargeDto[]> {
  const role = requireRole(session);
  const db = getDb();
  const conditions: SQL[] = [];
  if (contractId) {
    const contract = await accessibleContract(db, organizationId, session, contractId);
    conditions.push(eq(schema.rentalCharge.contractId, contract.id));
  }
  const rows = await db.select({ charge: schema.rentalCharge, advisorUserId: schema.rentalContract.advisorUserId })
    .from(schema.rentalCharge)
    .innerJoin(schema.rentalContract, and(
      eq(schema.rentalContract.organizationId, schema.rentalCharge.organizationId),
      eq(schema.rentalContract.id, schema.rentalCharge.contractId)
    ))
    .where(scoped(schema.rentalCharge.organizationId, organizationId, and(
      ...conditions,
      ...(role === "asesor" ? [eq(schema.rentalContract.advisorUserId, session.userId)] : [])
    )))
    .orderBy(desc(schema.rentalCharge.dueDate), desc(schema.rentalCharge.createdAt));
  const financials = await chargeFinancials(db, organizationId, rows.map((row) => row.charge));
  return rows.map((row) => toChargeDto(row.charge, financials.get(row.charge.id)!));
}

export async function listRentalPayments(
  organizationId: string,
  session: SesionAutorizacion,
  contractId?: string
): Promise<RentalPaymentDto[]> {
  const role = requireRole(session);
  const db = getDb();
  const conditions: SQL[] = [];
  if (contractId) {
    const contract = await accessibleContract(db, organizationId, session, contractId);
    conditions.push(eq(schema.rentalPayment.contractId, contract.id));
  }
  const rows = await db.select({ payment: schema.rentalPayment, advisorUserId: schema.rentalContract.advisorUserId })
    .from(schema.rentalPayment)
    .innerJoin(schema.rentalContract, and(
      eq(schema.rentalContract.organizationId, schema.rentalPayment.organizationId),
      eq(schema.rentalContract.id, schema.rentalPayment.contractId)
    ))
    .where(scoped(schema.rentalPayment.organizationId, organizationId, and(
      ...conditions,
      ...(role === "asesor" ? [eq(schema.rentalContract.advisorUserId, session.userId)] : [])
    )))
    .orderBy(desc(schema.rentalPayment.paidAt));
  return rows.map((row) => toPaymentDto(row.payment));
}

export async function getRentalContractDetail(
  organizationId: string,
  session: SesionAutorizacion,
  contractId: string
): Promise<RentalContractDetailDto> {
  const db = getDb();
  const contract = await accessibleContract(db, organizationId, session, contractId);
  const [charges, payments, events, applications, refunds] = await Promise.all([
    listRentalCharges(organizationId, session, contractId),
    listRentalPayments(organizationId, session, contractId),
    db.select().from(schema.rentalContractEvent)
      .where(scoped(schema.rentalContractEvent.organizationId, organizationId, eq(schema.rentalContractEvent.contractId, contract.id)))
      .orderBy(desc(schema.rentalContractEvent.createdAt)),
    db.select().from(schema.rentalChargeApplication)
      .where(scoped(schema.rentalChargeApplication.organizationId, organizationId, eq(schema.rentalChargeApplication.contractId, contract.id)))
      .orderBy(desc(schema.rentalChargeApplication.createdAt)),
    db.select().from(schema.rentalRefund)
      .where(scoped(schema.rentalRefund.organizationId, organizationId, eq(schema.rentalRefund.contractId, contract.id)))
      .orderBy(desc(schema.rentalRefund.createdAt)),
  ]);
  return {
    contract: toContractDto(contract),
    charges,
    payments,
    events: events.map((event) => ({
      id: event.id,
      contractId: event.contractId,
      eventType: event.eventType,
      effectiveDate: event.effectiveDate?.toISOString() ?? null,
      payload: event.payload,
      actorUserId: event.actorUserId,
      createdAt: event.createdAt.toISOString(),
    })),
    applications: applications.map((application) => ({
      id: application.id,
      sourceChargeId: application.sourceChargeId,
      targetChargeId: application.targetChargeId,
      amountCents: Number(application.amountCents),
      currency: application.currency as RentalCurrency,
      createdAt: application.createdAt.toISOString(),
    })),
    refunds: refunds.map((refund) => ({
      id: refund.id,
      chargeId: refund.chargeId,
      amountCents: Number(refund.amountCents),
      currency: refund.currency as RentalCurrency,
      method: refund.method,
      reference: refund.reference,
      reason: refund.reason,
      createdAt: refund.createdAt.toISOString(),
    })),
  };
}

export async function updateRentalContract(
  organizationId: string,
  session: SesionAutorizacion,
  contractId: string,
  input: {
    tenantName?: string;
    tenantPhone?: string | null;
    tenantEmail?: string | null;
    tenantContactId?: string | null;
    advisorUserId?: string | null;
    paymentDay?: number;
    notes?: string | null;
    idempotencyKey: string;
    requestHash: string;
  }
): Promise<{ contract: RentalContractDto; replayed: boolean }> {
  requireRole(session, true);
  const db = getDb();
  return db.transaction(async (tx) => {
    const contract = await accessibleContract(tx, organizationId, session, contractId, true);
    const [existing] = await tx.select().from(schema.rentalContractEvent)
      .where(scoped(schema.rentalContractEvent.organizationId, organizationId, eq(schema.rentalContractEvent.idempotencyKey, input.idempotencyKey))).limit(1);
    if (existing) {
      if (existing.contractId !== contractId || existing.payload.requestHash !== input.requestHash) {
        throw new RentalError(409, "idempotency_conflict", "La clave ya se usó con otros datos");
      }
      return { contract: toContractDto(contract), replayed: true };
    }
    if (input.paymentDay !== undefined && (!Number.isInteger(input.paymentDay) || input.paymentDay < 1 || input.paymentDay > 31)) {
      throw new RentalError(422, "invalid_payment_day", "El día de pago debe estar entre 1 y 31");
    }
    if (input.tenantName !== undefined && !input.tenantName.trim()) {
      throw new RentalError(422, "invalid_tenant", "El nombre del inquilino es obligatorio");
    }
    const advisorUserId = input.advisorUserId === undefined ? contract.advisorUserId : input.advisorUserId;
    if (advisorUserId) await assertMembership(tx, organizationId, advisorUserId);
    const tenantContactId = input.tenantContactId === undefined ? contract.tenantContactId : input.tenantContactId;
    if (tenantContactId) {
      const [contact] = await tx.select({ id: schema.contact.id }).from(schema.contact)
        .where(scoped(schema.contact.organizationId, organizationId, eq(schema.contact.id, tenantContactId))).limit(1);
      if (!contact) throw new RentalError(404, "not_found", "Contacto no encontrado");
    }
    const changes: Partial<typeof schema.rentalContract.$inferInsert> = { updatedAt: new Date() };
    if (input.tenantName !== undefined) changes.tenantName = input.tenantName.trim();
    if (input.tenantPhone !== undefined) changes.tenantPhone = input.tenantPhone;
    if (input.tenantEmail !== undefined) changes.tenantEmail = input.tenantEmail;
    if (input.tenantContactId !== undefined) changes.tenantContactId = input.tenantContactId;
    if (input.advisorUserId !== undefined) changes.advisorUserId = input.advisorUserId;
    if (input.paymentDay !== undefined) changes.paymentDay = input.paymentDay;
    if (input.notes !== undefined) changes.notes = input.notes;
    await tx.update(schema.rentalContract).set(changes)
      .where(scoped(schema.rentalContract.organizationId, organizationId, eq(schema.rentalContract.id, contractId)));
    await tx.insert(schema.rentalContractEvent).values({
      id: newId("rentalContractEvent"), organizationId, contractId, eventType: "contrato_actualizado",
      idempotencyKey: input.idempotencyKey, actorUserId: session.userId,
      payload: { requestHash: input.requestHash, changes },
    });
    const updated = await accessibleContract(tx, organizationId, session, contractId);
    return { contract: toContractDto(updated), replayed: false };
  });
}

export type CreateRentalContractInput = {
  propertyId: string;
  listingId?: string | null;
  tenantContactId?: string | null;
  tenantName: string;
  tenantPhone?: string | null;
  tenantEmail?: string | null;
  advisorUserId?: string | null;
  monthlyRentCents: number;
  depositCents?: number;
  currency: RentalCurrency;
  paymentDay: number;
  startDate: Date;
  endDate: Date;
  notes?: string | null;
  activateListing?: boolean;
  idempotencyKey: string;
  requestHash: string;
};

async function creationReplay(
  query: RentalQuery,
  organizationId: string,
  idempotencyKey: string,
  requestHash: string
): Promise<{ contractId: string; initialChargeId: string; depositChargeId: string | null } | null> {
  const [contract] = await query.select().from(schema.rentalContract)
    .where(scoped(schema.rentalContract.organizationId, organizationId, eq(schema.rentalContract.idempotencyKey, idempotencyKey)))
    .limit(1);
  if (!contract) return null;
  const [event] = await query.select().from(schema.rentalContractEvent)
    .where(scoped(schema.rentalContractEvent.organizationId, organizationId, and(
      eq(schema.rentalContractEvent.contractId, contract.id),
      eq(schema.rentalContractEvent.eventType, "creado")
    )))
    .limit(1);
  if (event?.payload.requestHash !== requestHash) {
    throw new RentalError(409, "idempotency_conflict", "La clave ya se usó con otros datos");
  }
  const charges = await query.select().from(schema.rentalCharge)
    .where(scoped(schema.rentalCharge.organizationId, organizationId, eq(schema.rentalCharge.contractId, contract.id)));
  const initial = charges.find((charge) => charge.kind === "mensual");
  const deposit = charges.find((charge) => charge.kind === "deposito");
  if (!initial) throw new RentalError(409, "incomplete_replay", "El contrato existe pero no tiene su cobro inicial");
  return { contractId: contract.id, initialChargeId: initial.id, depositChargeId: deposit?.id ?? null };
}

export async function createRentalContract(
  organizationId: string,
  session: SesionAutorizacion,
  input: CreateRentalContractInput
): Promise<{ contractId: string; initialChargeId: string; depositChargeId: string | null; replayed: boolean }> {
  requireRole(session, true);
  assertPositiveMoney(input.monthlyRentCents, "La renta mensual");
  assertNonNegativeMoney(input.depositCents ?? 0, "El depósito");
  if (!Number.isInteger(input.paymentDay) || input.paymentDay < 1 || input.paymentDay > 31) {
    throw new RentalError(422, "invalid_payment_day", "El día de pago debe estar entre 1 y 31");
  }
  const startDate = parseBusinessDate(input.startDate);
  const endDate = parseBusinessDate(input.endDate);
  if (endDate < startDate) throw new RentalError(422, "invalid_dates", "La finalización no puede ser anterior al inicio");
  const months = (endDate.getUTCFullYear() - startDate.getUTCFullYear()) * 12 + endDate.getUTCMonth() - startDate.getUTCMonth() + 1;
  if (months > 120) throw new RentalError(422, "invalid_dates", "El contrato no puede durar más de 120 periodos mensuales");
  const advisorUserId = input.advisorUserId ?? session.userId;
  const db = getDb();
  const replay = await creationReplay(db, organizationId, input.idempotencyKey, input.requestHash);
  if (replay) return { ...replay, replayed: true };

  const result = await db.transaction(async (tx) => {
    await lockProperty(tx, organizationId, input.propertyId);
    const replayAfterLock = await creationReplay(tx, organizationId, input.idempotencyKey, input.requestHash);
    if (replayAfterLock) return { ...replayAfterLock, replayed: true };
    await assertNoOverlappingContract(tx, organizationId, input.propertyId, startDate, endDate);
    await assertMembership(tx, organizationId, advisorUserId);
    if (input.tenantContactId) {
      const [contact] = await tx.select({ id: schema.contact.id }).from(schema.contact)
        .where(scoped(schema.contact.organizationId, organizationId, eq(schema.contact.id, input.tenantContactId))).limit(1);
      if (!contact) throw new RentalError(404, "not_found", "Contacto no encontrado");
    }
    const listing = await validateListingForContract(
      tx, organizationId, input.propertyId, input.listingId ?? null, input.activateListing !== false
    );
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
      advisorUserId,
      monthlyRentCents: input.monthlyRentCents,
      depositCents: input.depositCents ?? 0,
      currency: input.currency,
      paymentDay: input.paymentDay,
      startDate,
      endDate,
      status: "vigente",
      notes: input.notes ?? null,
      idempotencyKey: input.idempotencyKey,
      createdBy: session.userId,
    });
    await tx.insert(schema.rentalContractEvent).values({
      id: newId("rentalContractEvent"), organizationId, contractId, eventType: "creado",
      idempotencyKey: input.idempotencyKey, actorUserId: session.userId, effectiveDate: startDate,
      payload: { requestHash: input.requestHash, monthlyRentCents: input.monthlyRentCents, depositCents: input.depositCents ?? 0 },
    });
    if (listing && input.activateListing !== false) {
      await tx.update(schema.propertyListing).set({ status: "rentada", updatedAt: new Date() })
        .where(scoped(schema.propertyListing.organizationId, organizationId, eq(schema.propertyListing.id, listing.id)));
      await tx.insert(schema.propertyListingEvent).values({
        id: newId("propertyListingEvent"), organizationId, propertyListingId: listing.id,
        fromStatus: listing.status, toStatus: "rentada", actorUserId: session.userId,
        reason: `Contrato de arrendamiento ${contractId} activado`,
      });
    }
    const contractRow = (await tx.select().from(schema.rentalContract)
      .where(scoped(schema.rentalContract.organizationId, organizationId, eq(schema.rentalContract.id, contractId))).limit(1))[0];
    if (!contractRow) throw new RentalError(500, "contract_insert_failed", "No se pudo leer el contrato creado");
    const initial = await insertMonthlyCharge(tx, organizationId, contractRow, periodKeyFromDate(startDate));
    let depositChargeId: string | null = null;
    const depositCents = input.depositCents ?? 0;
    if (depositCents > 0) {
      const depositId = newId("rentalCharge");
      await tx.insert(schema.rentalCharge).values({
        id: depositId, organizationId, contractId, periodKey: periodKeyFromDate(startDate), kind: "deposito",
        idempotencyKey: "deposito:creacion", amountCents: depositCents, currency: input.currency,
        dueDate: chargeDueDate({ year: startDate.getUTCFullYear(), monthIndex0: startDate.getUTCMonth(), paymentDay: input.paymentDay, startDate, endDate }),
        status: "pendiente", notes: "Depósito de arrendamiento",
      });
      depositChargeId = depositId;
    }
    return { contractId, initialChargeId: initial.chargeId!, depositChargeId, replayed: false };
  });
  return result;
}

async function historicalMonthlyRate(
  tx: RentalTx,
  contract: ContractRow,
  periodKey: string
): Promise<number> {
  const { year, monthIndex0 } = parsePeriodKey(periodKey);
  const monthStart = utcDate(year, monthIndex0, 1);
  const events = await tx.select().from(schema.rentalContractEvent)
    .where(scoped(schema.rentalContractEvent.organizationId, contract.organizationId, and(
      eq(schema.rentalContractEvent.contractId, contract.id),
      eq(schema.rentalContractEvent.eventType, "renta_actualizada")
    )))
    .orderBy(schema.rentalContractEvent.effectiveDate);
  if (events.length === 0) return Number(contract.monthlyRentCents);
  for (let index = events.length - 1; index >= 0; index--) {
    const event = events[index];
    if (!event) continue;
    if (event.effectiveDate && event.effectiveDate <= monthStart) {
      const value = event.payload.newMonthlyCents;
      if (typeof value === "number") return value;
    }
  }
  const first = events[0];
  const previous = first?.payload.oldMonthlyCents;
  return typeof previous === "number" ? previous : Number(contract.monthlyRentCents);
}

export async function generateMonthlyCharge(
  organizationId: string,
  session: SesionAutorizacion,
  contractId: string,
  periodKey: string
): Promise<{ created: boolean; chargeId: string | null; amountCents: number | null }> {
  requireRole(session, true);
  parsePeriodKey(periodKey);
  const db = getDb();
  return db.transaction(async (tx) => {
    const contract = await accessibleContract(tx, organizationId, session, contractId, true);
    if (!["vigente", "por_vencer", "vencido", "renovado"].includes(contract.status)) {
      throw new RentalError(409, "contract_inactive", "No se pueden emitir cobros para este contrato");
    }
    const rate = await historicalMonthlyRate(tx, contract, periodKey);
    const result = await insertMonthlyCharge(tx, organizationId, contract, periodKey, rate);
    if (!result.created) {
      const [existing] = await tx.select().from(schema.rentalCharge)
        .where(scoped(schema.rentalCharge.organizationId, organizationId, and(
          eq(schema.rentalCharge.contractId, contractId), eq(schema.rentalCharge.idempotencyKey, `mensual:${periodKey}`)
        ))).limit(1);
      return { created: false, chargeId: existing?.id ?? null, amountCents: existing ? Number(existing.amountCents) : null };
    }
    return result;
  });
}

export async function changeContractRentWithProration(
  organizationId: string,
  session: SesionAutorizacion,
  contractId: string,
  input: { newMonthlyCents: number; effectiveDate: Date; idempotencyKey: string; requestHash: string }
): Promise<{ updated: boolean; adjustmentChargeId: string | null; adjustmentCents: number; replayed: boolean }> {
  requireRole(session, true);
  assertPositiveMoney(input.newMonthlyCents, "La renta nueva");
  const effectiveDate = parseBusinessDate(input.effectiveDate);
  const db = getDb();
  return db.transaction(async (tx) => {
    const contract = await accessibleContract(tx, organizationId, session, contractId, true);
    if (!ACTIVE_CONTRACT_STATUSES.includes(contract.status as typeof ACTIVE_CONTRACT_STATUSES[number])) {
      throw new RentalError(409, "contract_inactive", "No se puede ajustar un contrato terminado o renovado");
    }
    if (effectiveDate < contract.startDate || effectiveDate > contract.endDate) {
      throw new RentalError(422, "outside_contract", "La fecha efectiva debe pertenecer al contrato");
    }
    const [existing] = await tx.select().from(schema.rentalContractEvent)
      .where(scoped(schema.rentalContractEvent.organizationId, organizationId, eq(schema.rentalContractEvent.idempotencyKey, input.idempotencyKey))).limit(1);
    if (existing) {
      if (existing.contractId !== contractId || existing.payload.requestHash !== input.requestHash) throw new RentalError(409, "idempotency_conflict", "La clave ya se usó con otros datos");
      return {
        updated: false,
        adjustmentChargeId: typeof existing.payload.adjustmentChargeId === "string" ? existing.payload.adjustmentChargeId : null,
        adjustmentCents: typeof existing.payload.adjustmentCents === "number" ? existing.payload.adjustmentCents : 0,
        replayed: true,
      };
    }
    const oldMonthlyCents = Number(contract.monthlyRentCents);
    const proration = calculateMidMonthRentAdjustment({
      oldMonthlyCents, newMonthlyCents: input.newMonthlyCents, effectiveDate, contractEndDate: contract.endDate,
    });
    let adjustmentChargeId: string | null = null;
    if (proration.adjustmentCents !== 0) {
      const [duplicateAdjustment] = await tx.select({ id: schema.rentalCharge.id }).from(schema.rentalCharge)
        .where(scoped(schema.rentalCharge.organizationId, organizationId, and(
          eq(schema.rentalCharge.contractId, contractId), eq(schema.rentalCharge.idempotencyKey, proration.idempotencyKey)
        ))).limit(1);
      if (duplicateAdjustment) throw new RentalError(409, "adjustment_exists", "Ya existe un ajuste para esa fecha y renta");
      adjustmentChargeId = newId("rentalCharge");
      await tx.insert(schema.rentalCharge).values({
        id: adjustmentChargeId, organizationId, contractId, periodKey: proration.periodKey, kind: "ajuste",
        idempotencyKey: proration.idempotencyKey, amountCents: proration.adjustmentCents, currency: contract.currency,
        dueDate: effectiveDate, status: proration.adjustmentCents < 0 ? "credito" : "pendiente",
        prorationDays: proration.remainingDays, prorationTotalDays: proration.totalDaysInMonth,
        baseMonthlyCents: input.newMonthlyCents,
        notes: `Ajuste (${proration.remainingDays}/${proration.totalDaysInMonth} días desde ${proration.effectiveDateIso})`,
      });
    }
    await tx.update(schema.rentalContract).set({ monthlyRentCents: input.newMonthlyCents, updatedAt: new Date() })
      .where(scoped(schema.rentalContract.organizationId, organizationId, eq(schema.rentalContract.id, contractId)));
    await tx.insert(schema.rentalContractEvent).values({
      id: newId("rentalContractEvent"), organizationId, contractId, eventType: "renta_actualizada",
      idempotencyKey: input.idempotencyKey, actorUserId: session.userId, effectiveDate,
      payload: { requestHash: input.requestHash, oldMonthlyCents, newMonthlyCents: input.newMonthlyCents, adjustmentCents: proration.adjustmentCents, adjustmentChargeId },
    });
    return { updated: true, adjustmentChargeId, adjustmentCents: proration.adjustmentCents, replayed: false };
  });
}

async function lockedCharge(
  tx: RentalTx,
  organizationId: string,
  chargeId: string
): Promise<ChargeRow> {
  const [charge] = await tx.select().from(schema.rentalCharge)
    .where(scoped(schema.rentalCharge.organizationId, organizationId, eq(schema.rentalCharge.id, chargeId)))
    .limit(1).for("update");
  if (!charge) throw new RentalError(404, "not_found", "Cobro no encontrado");
  return charge;
}

async function authorizeCharge(
  tx: RentalTx,
  organizationId: string,
  session: SesionAutorizacion,
  charge: ChargeRow
): Promise<ContractRow> {
  const role = requireRole(session);
  const [contract] = await tx.select().from(schema.rentalContract)
    .where(scoped(schema.rentalContract.organizationId, organizationId, eq(schema.rentalContract.id, charge.contractId))).limit(1);
  if (!contract || (role === "asesor" && contract.advisorUserId !== session.userId)) {
    throw new RentalError(404, "not_found", "Cobro no encontrado");
  }
  return contract;
}

export async function recordChargePayment(
  organizationId: string,
  session: SesionAutorizacion,
  chargeId: string,
  input: { amountCents?: number; method: PaymentMethod; reference?: string | null; idempotencyKey: string; requestHash: string }
): Promise<{ ok: true; paymentId: string; chargeId: string; amountCents: number; balanceCents: number; status: ChargeStatus; replayed: boolean }> {
  requireRole(session);
  if (!isPaymentMethod(input.method)) throw new RentalError(422, "invalid_method", "Método de pago inválido");
  const db = getDb();
  return db.transaction(async (tx) => {
    const charge = await lockedCharge(tx, organizationId, chargeId);
    await authorizeCharge(tx, organizationId, session, charge);
    const [existing] = await tx.select().from(schema.rentalPayment)
      .where(scoped(schema.rentalPayment.organizationId, organizationId, eq(schema.rentalPayment.idempotencyKey, input.idempotencyKey))).limit(1);
    if (existing) {
      if (existing.requestHash !== input.requestHash || existing.chargeId !== chargeId) {
        throw new RentalError(409, "idempotency_conflict", "La clave ya se usó con otros datos");
      }
      const financial = (await chargeFinancials(tx, organizationId, [charge])).get(charge.id)!;
      const dto = toChargeDto(charge, financial);
      return { ok: true, paymentId: existing.id, chargeId, amountCents: Number(existing.amountCents), balanceCents: dto.balanceCents, status: dto.status, replayed: true };
    }
    if (charge.kind === "ajuste" && Number(charge.amountCents) < 0) {
      throw new RentalError(422, "credit_not_payable", "Un ajuste negativo es un crédito, no un cobro");
    }
    if (["cancelado", "reembolsado", "aplicado"].includes(charge.status)) {
      throw new RentalError(409, "charge_not_payable", "El cobro no admite pagos");
    }
    const financial = (await chargeFinancials(tx, organizationId, [charge])).get(charge.id)!;
    const before = toChargeDto(charge, financial);
    if (before.balanceCents <= 0) throw new RentalError(409, "already_settled", "El cobro ya está liquidado");
    const amountCents = input.amountCents ?? before.balanceCents;
    assertPositiveMoney(amountCents, "El pago");
    if (amountCents > before.balanceCents) throw new RentalError(422, "overpayment", "El pago supera el saldo del cobro");
    const paymentId = newId("rentalPayment");
    await tx.insert(schema.rentalPayment).values({
      id: paymentId, organizationId, chargeId, contractId: charge.contractId, amountCents,
      currency: charge.currency, method: input.method, reference: input.reference ?? null,
      idempotencyKey: input.idempotencyKey, requestHash: input.requestHash, recordedBy: session.userId,
    });
    const afterFinancial = { ...financial, paid: financial.paid + amountCents };
    const after = toChargeDto(charge, afterFinancial);
    await tx.update(schema.rentalCharge).set({ status: after.status, updatedAt: new Date() })
      .where(scoped(schema.rentalCharge.organizationId, organizationId, eq(schema.rentalCharge.id, chargeId)));
    return { ok: true, paymentId, chargeId, amountCents, balanceCents: after.balanceCents, status: after.status, replayed: false };
  });
}

async function lockCharges(
  tx: RentalTx,
  organizationId: string,
  ids: string[]
): Promise<Map<string, ChargeRow>> {
  const uniqueIds = [...new Set(ids)].sort();
  const rows = await tx.select().from(schema.rentalCharge)
    .where(scoped(schema.rentalCharge.organizationId, organizationId, inArray(schema.rentalCharge.id, uniqueIds)))
    .orderBy(schema.rentalCharge.id).for("update");
  const map = new Map(rows.map((row) => [row.id, row]));
  if (map.size !== uniqueIds.length) throw new RentalError(404, "not_found", "Cobro no encontrado");
  return map;
}

export async function applyRentalCredit(
  organizationId: string,
  session: SesionAutorizacion,
  input: { sourceChargeId: string; targetChargeId: string; amountCents: number; idempotencyKey: string; requestHash: string }
): Promise<{ ok: true; applicationId: string; replayed: boolean }> {
  requireRole(session, true);
  assertPositiveMoney(input.amountCents, "El crédito aplicado");
  const db = getDb();
  return db.transaction(async (tx) => {
    const charges = await lockCharges(tx, organizationId, [input.sourceChargeId, input.targetChargeId]);
    const source = charges.get(input.sourceChargeId)!;
    const target = charges.get(input.targetChargeId)!;
    await accessibleContract(tx, organizationId, session, source.contractId, true);
    if (source.contractId !== target.contractId || source.currency !== target.currency) {
      throw new RentalError(422, "invalid_credit", "Los cobros deben pertenecer al mismo contrato y moneda");
    }
    const [existing] = await tx.select().from(schema.rentalChargeApplication)
      .where(scoped(schema.rentalChargeApplication.organizationId, organizationId, eq(schema.rentalChargeApplication.idempotencyKey, input.idempotencyKey))).limit(1);
    if (existing) {
      const [event] = await tx.select().from(schema.rentalContractEvent)
        .where(scoped(schema.rentalContractEvent.organizationId, organizationId, eq(schema.rentalContractEvent.idempotencyKey, `apply:${input.idempotencyKey}`))).limit(1);
      if (existing.sourceChargeId !== source.id || existing.targetChargeId !== target.id || Number(existing.amountCents) !== input.amountCents || event?.payload.requestHash !== input.requestHash) {
        throw new RentalError(409, "idempotency_conflict", "La clave ya se usó con otros datos");
      }
      return { ok: true, applicationId: existing.id, replayed: true };
    }
    if (!(source.kind === "deposito" || (source.kind === "ajuste" && Number(source.amountCents) < 0))) {
      throw new RentalError(422, "invalid_credit_source", "La fuente debe ser un depósito o ajuste negativo");
    }
    if (!(target.kind === "mensual" || (target.kind === "ajuste" && Number(target.amountCents) > 0)) || target.status === "cancelado") {
      throw new RentalError(422, "invalid_credit_target", "El destino debe ser un cargo positivo pendiente");
    }
    const financials = await chargeFinancials(tx, organizationId, [source, target]);
    const sourceFinancial = financials.get(source.id)!;
    const targetFinancial = financials.get(target.id)!;
    const available = source.kind === "deposito"
      ? Math.max(0, sourceFinancial.paid - sourceFinancial.refunded - sourceFinancial.outgoing)
      : Math.max(0, -Number(source.amountCents) + sourceFinancial.outgoing);
    const targetBalance = calculateChargeBalance({
      amountCents: Number(target.amountCents), paidCents: targetFinancial.paid,
      incomingAppliedCents: targetFinancial.incoming, outgoingAppliedCents: targetFinancial.outgoing,
    });
    if (available <= 0) throw new RentalError(409, "credit_unavailable", "El crédito ya no está disponible");
    if (input.amountCents > available) throw new RentalError(422, "credit_exceeded", "El crédito supera el saldo disponible");
    if (targetBalance <= 0 || input.amountCents > targetBalance) throw new RentalError(422, "target_exceeded", "El crédito supera el saldo del cobro destino");
    const applicationId = newId("rentalChargeApplication");
    await tx.insert(schema.rentalChargeApplication).values({
      id: applicationId, organizationId, contractId: source.contractId, sourceChargeId: source.id,
      targetChargeId: target.id, amountCents: input.amountCents, currency: source.currency,
      idempotencyKey: input.idempotencyKey, appliedBy: session.userId,
    });
    const sourceAfter = { ...sourceFinancial, outgoing: sourceFinancial.outgoing + input.amountCents };
    const sourceDto = toChargeDto(source, sourceAfter);
    const targetAfter = { ...targetFinancial, incoming: targetFinancial.incoming + input.amountCents };
    const targetDto = toChargeDto(target, targetAfter);
    await tx.update(schema.rentalCharge).set({ status: sourceDto.status, updatedAt: new Date() })
      .where(scoped(schema.rentalCharge.organizationId, organizationId, eq(schema.rentalCharge.id, source.id)));
    await tx.update(schema.rentalCharge).set({ status: targetDto.status, updatedAt: new Date() })
      .where(scoped(schema.rentalCharge.organizationId, organizationId, eq(schema.rentalCharge.id, target.id)));
    await tx.insert(schema.rentalContractEvent).values({
      id: newId("rentalContractEvent"), organizationId, contractId: source.contractId, eventType: "credito_aplicado",
      idempotencyKey: `apply:${input.idempotencyKey}`, actorUserId: session.userId,
      payload: { requestHash: input.requestHash, applicationId, sourceChargeId: source.id, targetChargeId: target.id, amountCents: input.amountCents },
    });
    return { ok: true, applicationId, replayed: false };
  });
}

export async function refundRentalDeposit(
  organizationId: string,
  session: SesionAutorizacion,
  input: { chargeId: string; amountCents: number; method: PaymentMethod; reference?: string | null; reason: string; idempotencyKey: string; requestHash: string }
): Promise<{ ok: true; refundId: string; depositHeldCents: number; replayed: boolean }> {
  requireRole(session, true);
  assertPositiveMoney(input.amountCents, "El reembolso");
  if (!input.reason.trim()) throw new RentalError(422, "reason_required", "Indica el motivo del reembolso");
  if (!isPaymentMethod(input.method)) throw new RentalError(422, "invalid_method", "Método inválido");
  const db = getDb();
  return db.transaction(async (tx) => {
    const charge = await lockedCharge(tx, organizationId, input.chargeId);
    await accessibleContract(tx, organizationId, session, charge.contractId, true);
    const [existing] = await tx.select().from(schema.rentalRefund)
      .where(scoped(schema.rentalRefund.organizationId, organizationId, eq(schema.rentalRefund.idempotencyKey, input.idempotencyKey))).limit(1);
    if (existing) {
      const [event] = await tx.select().from(schema.rentalContractEvent)
        .where(scoped(schema.rentalContractEvent.organizationId, organizationId, eq(schema.rentalContractEvent.idempotencyKey, `refund:${input.idempotencyKey}`))).limit(1);
      if (existing.chargeId !== charge.id || Number(existing.amountCents) !== input.amountCents || event?.payload.requestHash !== input.requestHash) {
        throw new RentalError(409, "idempotency_conflict", "La clave ya se usó con otros datos");
      }
      const financial = (await chargeFinancials(tx, organizationId, [charge])).get(charge.id)!;
      const dto = toChargeDto(charge, financial);
      return { ok: true, refundId: existing.id, depositHeldCents: dto.depositHeldCents, replayed: true };
    }
    if (charge.kind !== "deposito") throw new RentalError(422, "not_deposit", "El cobro no es un depósito");
    const financial = (await chargeFinancials(tx, organizationId, [charge])).get(charge.id)!;
    const held = Math.max(0, financial.paid - financial.refunded - financial.outgoing);
    if (input.amountCents > held) throw new RentalError(422, "refund_exceeded", "El reembolso supera el depósito disponible");
    const refundId = newId("rentalRefund");
    await tx.insert(schema.rentalRefund).values({
      id: refundId, organizationId, contractId: charge.contractId, chargeId: charge.id,
      amountCents: input.amountCents, currency: charge.currency, method: input.method,
      reference: input.reference ?? null, reason: input.reason.trim(), idempotencyKey: input.idempotencyKey,
      refundedBy: session.userId,
    });
    const after = toChargeDto(charge, { ...financial, refunded: financial.refunded + input.amountCents });
    await tx.update(schema.rentalCharge).set({ status: after.status, updatedAt: new Date() })
      .where(scoped(schema.rentalCharge.organizationId, organizationId, eq(schema.rentalCharge.id, charge.id)));
    await tx.insert(schema.rentalContractEvent).values({
      id: newId("rentalContractEvent"), organizationId, contractId: charge.contractId, eventType: "deposito_reembolsado",
      idempotencyKey: `refund:${input.idempotencyKey}`, actorUserId: session.userId,
      payload: { requestHash: input.requestHash, refundId, chargeId: charge.id, amountCents: input.amountCents },
    });
    return { ok: true, refundId, depositHeldCents: after.depositHeldCents, replayed: false };
  });
}

export async function renewRentalContract(
  organizationId: string,
  session: SesionAutorizacion,
  contractId: string,
  input: { endDate: Date; monthlyRentCents?: number; depositCents?: number; paymentDay?: number; advisorUserId?: string | null; notes?: string | null; idempotencyKey: string; requestHash: string }
): Promise<{ contractId: string; initialChargeId: string; replayed: boolean }> {
  requireRole(session, true);
  const db = getDb();
  return db.transaction(async (tx) => {
    const previous = await accessibleContract(tx, organizationId, session, contractId, true);
    await lockProperty(tx, organizationId, previous.propertyId);
    const [existing] = await tx.select().from(schema.rentalContractEvent)
      .where(scoped(schema.rentalContractEvent.organizationId, organizationId, eq(schema.rentalContractEvent.idempotencyKey, input.idempotencyKey))).limit(1);
    if (existing) {
      if (existing.contractId !== contractId || existing.payload.requestHash !== input.requestHash) throw new RentalError(409, "idempotency_conflict", "La clave ya se usó con otros datos");
      const renewedId = existing.payload.renewedContractId;
      if (typeof renewedId !== "string") throw new RentalError(409, "incomplete_replay", "La renovación no tiene contrato destino");
      const charges = await tx.select().from(schema.rentalCharge)
        .where(scoped(schema.rentalCharge.organizationId, organizationId, eq(schema.rentalCharge.contractId, renewedId)));
      const initial = charges.find((charge) => charge.kind === "mensual");
      if (!initial) throw new RentalError(409, "incomplete_replay", "La renovación no tiene cobro inicial");
      return { contractId: renewedId, initialChargeId: initial.id, replayed: true };
    }
    if (previous.status === "terminado" || previous.status === "renovado") {
      throw new RentalError(409, "contract_inactive", "Este contrato ya no admite renovación");
    }
    const startDate = addUtcDays(previous.endDate, 1);
    const endDate = parseBusinessDate(input.endDate);
    if (endDate < startDate) throw new RentalError(422, "invalid_dates", "La renovación debe iniciar después del contrato actual");
    const renewalMonths = (endDate.getUTCFullYear() - startDate.getUTCFullYear()) * 12 + endDate.getUTCMonth() - startDate.getUTCMonth() + 1;
    if (renewalMonths > 120) throw new RentalError(422, "invalid_dates", "La renovación no puede durar más de 120 periodos mensuales");
    const monthlyRentCents = input.monthlyRentCents ?? Number(previous.monthlyRentCents);
    const depositCents = input.depositCents ?? 0;
    assertPositiveMoney(monthlyRentCents, "La renta mensual");
    assertNonNegativeMoney(depositCents, "El depósito");
    const advisorUserId = input.advisorUserId ?? previous.advisorUserId ?? session.userId;
    await assertMembership(tx, organizationId, advisorUserId);
    await assertNoOverlappingContract(tx, organizationId, previous.propertyId, startDate, endDate);
    const renewedId = newId("rentalContract");
    await tx.insert(schema.rentalContract).values({
      id: renewedId, organizationId, propertyId: previous.propertyId, listingId: previous.listingId,
      tenantContactId: previous.tenantContactId, tenantName: previous.tenantName, tenantPhone: previous.tenantPhone,
      tenantEmail: previous.tenantEmail, advisorUserId, monthlyRentCents, depositCents,
      currency: previous.currency, paymentDay: input.paymentDay ?? previous.paymentDay, startDate, endDate,
      status: "vigente", notes: input.notes ?? previous.notes, idempotencyKey: `renew:${input.idempotencyKey}`,
      renewedFromContractId: previous.id, createdBy: session.userId,
    });
    const renewedRow = (await tx.select().from(schema.rentalContract)
      .where(scoped(schema.rentalContract.organizationId, organizationId, eq(schema.rentalContract.id, renewedId))).limit(1))[0];
    if (!renewedRow) throw new RentalError(500, "renewal_insert_failed", "No se pudo leer el contrato renovado");
    const initial = await insertMonthlyCharge(tx, organizationId, renewedRow, periodKeyFromDate(startDate));
    let depositChargeId: string | null = null;
    if (depositCents > 0) {
      depositChargeId = newId("rentalCharge");
      await tx.insert(schema.rentalCharge).values({
        id: depositChargeId, organizationId, contractId: renewedId, periodKey: periodKeyFromDate(startDate), kind: "deposito",
        idempotencyKey: "deposito:creacion", amountCents: depositCents, currency: previous.currency,
        dueDate: startDate, status: "pendiente", notes: "Depósito de renovación",
      });
    }
    await tx.update(schema.rentalContract).set({ status: "renovado", updatedAt: new Date() })
      .where(scoped(schema.rentalContract.organizationId, organizationId, eq(schema.rentalContract.id, previous.id)));
    await tx.insert(schema.rentalContractEvent).values({
      id: newId("rentalContractEvent"), organizationId, contractId: previous.id, eventType: "renovado",
      idempotencyKey: input.idempotencyKey, actorUserId: session.userId, effectiveDate: startDate,
      payload: { requestHash: input.requestHash, renewedContractId: renewedId, initialChargeId: initial.chargeId, depositChargeId },
    });
    await tx.insert(schema.rentalContractEvent).values({
      id: newId("rentalContractEvent"), organizationId, contractId: renewedId, eventType: "creado",
      idempotencyKey: `renewal:${input.idempotencyKey}`, actorUserId: session.userId, effectiveDate: startDate,
      payload: { requestHash: input.requestHash, renewedFromContractId: previous.id },
    });
    return { contractId: renewedId, initialChargeId: initial.chargeId!, replayed: false };
  });
}

export async function terminateRentalContract(
  organizationId: string,
  session: SesionAutorizacion,
  contractId: string,
  input: { terminatedOn: Date; reason: string; idempotencyKey: string; requestHash: string }
): Promise<{ ok: true; adjustmentChargeId: string | null; listingReleased: boolean; replayed: boolean }> {
  requireRole(session, true);
  if (!input.reason.trim()) throw new RentalError(422, "reason_required", "Indica el motivo de la terminación");
  const terminatedOn = parseBusinessDate(input.terminatedOn);
  const db = getDb();
  return db.transaction(async (tx) => {
    const contract = await accessibleContract(tx, organizationId, session, contractId, true);
    await lockProperty(tx, organizationId, contract.propertyId);
    const [existing] = await tx.select().from(schema.rentalContractEvent)
      .where(scoped(schema.rentalContractEvent.organizationId, organizationId, eq(schema.rentalContractEvent.idempotencyKey, input.idempotencyKey))).limit(1);
    if (existing) {
      if (existing.contractId !== contractId || existing.payload.requestHash !== input.requestHash) throw new RentalError(409, "idempotency_conflict", "La clave ya se usó con otros datos");
      return {
        ok: true,
        adjustmentChargeId: typeof existing.payload.adjustmentChargeId === "string" ? existing.payload.adjustmentChargeId : null,
        listingReleased: existing.payload.listingReleased === true,
        replayed: true,
      };
    }
    if (contract.status === "terminado" || contract.status === "renovado") {
      throw new RentalError(409, "contract_inactive", "Este contrato ya no admite terminación");
    }
    if (terminatedOn < contract.startDate || terminatedOn > contract.endDate) {
      throw new RentalError(422, "outside_contract", "La fecha de terminación debe pertenecer al contrato");
    }
    await tx.update(schema.rentalContract).set({ status: "terminado", terminatedOn, updatedAt: new Date() })
      .where(scoped(schema.rentalContract.organizationId, organizationId, eq(schema.rentalContract.id, contract.id)));

    const periodKey = periodKeyFromDate(terminatedOn);
    const monthlyCharges = await tx.select().from(schema.rentalCharge)
      .where(scoped(schema.rentalCharge.organizationId, organizationId, and(
        eq(schema.rentalCharge.contractId, contract.id), eq(schema.rentalCharge.kind, "mensual")
      )));
    const periodCharges = await tx.select().from(schema.rentalCharge)
      .where(scoped(schema.rentalCharge.organizationId, organizationId, and(
        eq(schema.rentalCharge.contractId, contract.id), eq(schema.rentalCharge.periodKey, periodKey)
      )));
    const currentCharges = periodCharges.filter((charge) => charge.kind !== "deposito");
    const chargedCents = currentCharges.reduce((sum, charge) => sum + Number(charge.amountCents), 0);
    const { year, monthIndex0 } = parsePeriodKey(periodKey);
    const expected = calculateMonthlyRentCharge({
      monthlyRentCents: Number(contract.monthlyRentCents), paymentDay: contract.paymentDay,
      startDate: contract.startDate, endDate: terminatedOn, year, monthIndex0,
    });
    let adjustmentChargeId: string | null = null;
    const finalAdjustment = (expected?.amountCents ?? 0) - chargedCents;
    if (finalAdjustment !== 0) {
      adjustmentChargeId = newId("rentalCharge");
      await tx.insert(schema.rentalCharge).values({
        id: adjustmentChargeId, organizationId, contractId: contract.id, periodKey, kind: "ajuste",
        idempotencyKey: `terminacion:${periodKey}:${businessDateString(terminatedOn)}`,
        amountCents: finalAdjustment, currency: contract.currency, dueDate: terminatedOn,
        status: finalAdjustment < 0 ? "credito" : "pendiente", baseMonthlyCents: Number(contract.monthlyRentCents),
        notes: `Ajuste por terminación el ${businessDateString(terminatedOn)}`,
      });
    }
    const futureCharges = monthlyCharges.filter((charge) => charge.periodKey > periodKey);
    for (const charge of futureCharges) {
      const [paid] = await tx.select({ total: sql<number>`coalesce(sum(${schema.rentalPayment.amountCents}), 0)::bigint` })
        .from(schema.rentalPayment)
        .where(scoped(schema.rentalPayment.organizationId, organizationId, eq(schema.rentalPayment.chargeId, charge.id)));
      const paidCents = Number(paid?.total ?? 0);
      await tx.update(schema.rentalCharge).set({ status: "cancelado", updatedAt: new Date() })
        .where(scoped(schema.rentalCharge.organizationId, organizationId, eq(schema.rentalCharge.id, charge.id)));
      if (paidCents > 0) {
        await tx.insert(schema.rentalCharge).values({
          id: newId("rentalCharge"), organizationId, contractId: contract.id, periodKey: charge.periodKey,
          kind: "ajuste", idempotencyKey: `terminacion_credito:${charge.periodKey}`, amountCents: -paidCents,
          currency: charge.currency, dueDate: terminatedOn, status: "credito",
          notes: `Devolución en crédito por cobro anticipado ${charge.periodKey}`,
        });
      }
    }

    const [otherActive] = await tx.select({ id: schema.rentalContract.id }).from(schema.rentalContract)
      .where(scoped(schema.rentalContract.organizationId, organizationId, and(
        eq(schema.rentalContract.propertyId, contract.propertyId),
        inArray(schema.rentalContract.status, [...ACTIVE_CONTRACT_STATUSES]),
        lte(schema.rentalContract.startDate, contract.endDate),
        gte(schema.rentalContract.endDate, contract.startDate)
      ))).limit(1);
    let listingReleased = false;
    if (!otherActive && contract.listingId) {
      const [listing] = await tx.select().from(schema.propertyListing)
        .where(scoped(schema.propertyListing.organizationId, organizationId, eq(schema.propertyListing.id, contract.listingId))).limit(1);
      if (listing?.status === "rentada") {
        const transition = validateListingTransition({
          from: "rentada", to: "activa", operation: "renta", reason: input.reason, contractTerminated: true,
        });
        if (!transition.ok) throw new RentalError(409, "invalid_listing_transition", "No se pudo reactivar la publicación");
        await tx.update(schema.propertyListing).set({ status: "activa", updatedAt: new Date() })
          .where(scoped(schema.propertyListing.organizationId, organizationId, eq(schema.propertyListing.id, listing.id)));
        await tx.insert(schema.propertyListingEvent).values({
          id: newId("propertyListingEvent"), organizationId, propertyListingId: listing.id,
          fromStatus: "rentada", toStatus: "activa", actorUserId: session.userId,
          reason: `Contrato ${contract.id} terminado: ${input.reason.trim()}`,
        });
        listingReleased = true;
      }
    }
    await tx.insert(schema.rentalContractEvent).values({
      id: newId("rentalContractEvent"), organizationId, contractId: contract.id, eventType: "terminado",
      idempotencyKey: input.idempotencyKey, actorUserId: session.userId, effectiveDate: terminatedOn,
      payload: { requestHash: input.requestHash, reason: input.reason.trim(), adjustmentChargeId, listingReleased },
    });
    return { ok: true, adjustmentChargeId, listingReleased, replayed: false };
  });
}
