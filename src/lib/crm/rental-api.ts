import type {
  ChargeKind,
  ContractStatus,
  Currency,
  PaymentStatus,
  RentalChargeApplication,
  RentalContract,
  RentalContractDetail,
  RentalContractEvent,
  RentalPayment,
  RentalPaymentMethod,
  RentalRefund,
  RentPayment,
} from "@/types/crm";
import { apiRequest } from "@/lib/crm/property-api";

type ApiContract = {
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
  currency: Currency;
  paymentDay: number;
  startDate: string;
  endDate: string;
  status: string;
  notes: string | null;
  renewedFromContractId: string | null;
  terminatedOn: string | null;
};

type ApiCharge = {
  id: string;
  contractId: string;
  periodKey: string;
  kind: ChargeKind;
  amountCents: number;
  currency: Currency;
  dueDate: string;
  status: string;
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
};

type ApiPayment = Omit<RentalPayment, "currency"> & { currency: Currency };
type ApiEvent = Omit<RentalContractEvent, "payload"> & { payload: Record<string, unknown> };
type ApiApplication = Omit<RentalChargeApplication, "currency"> & { currency: Currency };
type ApiRefund = Omit<RentalRefund, "currency"> & { currency: Currency };

const CONTRACT_STATUS: Record<string, ContractStatus> = {
  vigente: "Vigente",
  por_vencer: "Por vencer",
  vencido: "Vencido",
  renovado: "Renovado",
  terminado: "Terminado",
};

const CHARGE_STATUS: Record<string, PaymentStatus> = {
  pendiente: "Pendiente",
  parcial: "Parcial",
  pagado: "Pagado",
  atrasado: "Atrasado",
  credito: "Crédito",
  aplicado: "Aplicado",
  cancelado: "Cancelado",
  reembolsado: "Reembolsado",
};

function mapContract(contract: ApiContract): RentalContract {
  return {
    id: contract.id,
    propertyId: contract.propertyId,
    listingId: contract.listingId,
    tenantContactId: contract.tenantContactId,
    tenantName: contract.tenantName,
    tenantPhone: contract.tenantPhone ?? "",
    tenantEmail: contract.tenantEmail,
    advisorId: contract.advisorUserId ?? "",
    startDate: contract.startDate.slice(0, 10),
    endDate: contract.endDate.slice(0, 10),
    monthlyRentCents: contract.monthlyRentCents,
    monthlyRentMXN: contract.currency === "MXN" ? contract.monthlyRentCents / 100 : 0,
    depositCents: contract.depositCents,
    currency: contract.currency,
    paymentDay: contract.paymentDay,
    status: CONTRACT_STATUS[contract.status] ?? "Vigente",
    notes: contract.notes,
    renewedFromContractId: contract.renewedFromContractId,
    terminatedOn: contract.terminatedOn?.slice(0, 10) ?? null,
  };
}

function mapCharge(charge: ApiCharge): RentPayment {
  return {
    id: charge.id,
    contractId: charge.contractId,
    period: charge.periodKey,
    dueDate: charge.dueDate.slice(0, 10),
    amountCents: charge.amountCents,
    amountMXN: charge.currency === "MXN" ? charge.amountCents / 100 : 0,
    currency: charge.currency,
    kind: charge.kind,
    status: CHARGE_STATUS[charge.status] ?? "Pendiente",
    paidCents: charge.paidCents,
    appliedCents: charge.appliedCents,
    usedCreditCents: charge.usedCreditCents,
    refundedCents: charge.refundedCents,
    balanceCents: charge.balanceCents,
    availableCreditCents: charge.availableCreditCents,
    depositHeldCents: charge.depositHeldCents,
    prorationDays: charge.prorationDays,
    prorationTotalDays: charge.prorationTotalDays,
    baseMonthlyCents: charge.baseMonthlyCents,
    notes: charge.notes,
  };
}

function mutationInit(method: string, body: unknown): RequestInit {
  return {
    method,
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": crypto.randomUUID(),
    },
    body: JSON.stringify(body),
  };
}

export function moneyToCents(value: string): number {
  const normalized = value.trim().replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) {
    throw new Error("Captura un importe válido con máximo dos decimales");
  }
  const [whole = "0", fraction = ""] = normalized.split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(cents) || cents <= 0) {
    throw new Error("El importe debe ser mayor que cero");
  }
  return cents;
}

export function centsToInput(cents: number): string {
  return (cents / 100).toFixed(2);
}

export function formatMoney(cents: number, currency: Currency): string {
  return new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}

export function formatBusinessDate(value: string): string {
  return new Intl.DateTimeFormat("es-MX", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(value));
}

export function chargeKindLabel(kind: ChargeKind): string {
  return { mensual: "Renta mensual", ajuste: "Ajuste", deposito: "Depósito" }[kind];
}

export function paymentMethodLabel(method?: string): string {
  return {
    spei: "SPEI",
    efectivo: "Efectivo",
    tarjeta: "Tarjeta",
    cheque: "Cheque",
    otro: "Otro",
  }[method ?? ""] ?? method ?? "Sin método";
}

export async function loadRentalData(): Promise<{
  contracts: RentalContract[];
  charges: RentPayment[];
  payments: RentalPayment[];
}> {
  const data = await apiRequest<{ contracts: ApiContract[]; charges: ApiCharge[]; payments: ApiPayment[] }>(
    "/api/rentas/contratos",
  );
  return {
    contracts: data.contracts.map(mapContract),
    charges: data.charges.map(mapCharge),
    payments: data.payments,
  };
}

export async function loadRentalContractDetail(contractId: string): Promise<RentalContractDetail> {
  const data = await apiRequest<{
    contract: ApiContract;
    charges: ApiCharge[];
    payments: ApiPayment[];
    events: ApiEvent[];
    applications: ApiApplication[];
    refunds: ApiRefund[];
  }>(`/api/rentas/contratos/${encodeURIComponent(contractId)}`);
  return {
    contract: mapContract(data.contract),
    charges: data.charges.map(mapCharge),
    payments: data.payments,
    events: data.events,
    applications: data.applications,
    refunds: data.refunds,
  };
}

export type CreateRentalInput = {
  propertyId: string;
  listingId: string;
  tenantContactId: string | null;
  tenantName: string;
  tenantPhone: string | null;
  tenantEmail: string | null;
  advisorUserId: string;
  monthlyRentCents: number;
  depositCents: number;
  currency: Currency;
  paymentDay: number;
  startDate: string;
  endDate: string;
  notes: string | null;
};

export type UpdateRentalInput = {
  tenantName: string;
  tenantPhone: string | null;
  tenantEmail: string | null;
  tenantContactId: string | null;
  advisorUserId: string;
  paymentDay: number;
  notes: string | null;
};

export function createRental(input: CreateRentalInput) {
  return apiRequest(`/api/rentas/contratos`, mutationInit("POST", input));
}

export function updateRental(contractId: string, input: UpdateRentalInput) {
  return apiRequest(`/api/rentas/contratos/${encodeURIComponent(contractId)}`, mutationInit("PATCH", input));
}

export function issueRentalCharge(contractId: string, periodKey: string) {
  return apiRequest(
    `/api/rentas/contratos/${encodeURIComponent(contractId)}/cobros`,
    mutationInit("POST", { periodKey }),
  );
}

export function adjustRentalRent(contractId: string, newMonthlyCents: number, effectiveDate: string) {
  return apiRequest(
    `/api/rentas/contratos/${encodeURIComponent(contractId)}/prorrateo`,
    mutationInit("POST", { newMonthlyCents, effectiveDate }),
  );
}

export function payRentalCharge(
  chargeId: string,
  input: { amountCents: number; method: RentalPaymentMethod; reference: string | null },
) {
  return apiRequest(`/api/rentas/cobros/${encodeURIComponent(chargeId)}/pagar`, mutationInit("POST", input));
}

export function applyRentalCredit(sourceChargeId: string, targetChargeId: string, amountCents: number) {
  return apiRequest("/api/rentas/cobros/aplicar", mutationInit("POST", {
    sourceChargeId,
    targetChargeId,
    amountCents,
  }));
}

export function refundRentalDeposit(
  chargeId: string,
  input: { amountCents: number; method: RentalPaymentMethod; reference: string | null; reason: string },
) {
  return apiRequest(
    `/api/rentas/depositos/${encodeURIComponent(chargeId)}/reembolsar`,
    mutationInit("POST", input),
  );
}

export function renewRental(
  contractId: string,
  input: {
    endDate: string;
    monthlyRentCents: number;
    depositCents: number;
    paymentDay: number;
    advisorUserId: string;
    notes: string | null;
  },
) {
  return apiRequest(
    `/api/rentas/contratos/${encodeURIComponent(contractId)}/renovar`,
    mutationInit("POST", input),
  );
}

export function terminateRental(contractId: string, terminatedOn: string, reason: string) {
  return apiRequest(
    `/api/rentas/contratos/${encodeURIComponent(contractId)}/terminar`,
    mutationInit("POST", { terminatedOn, reason }),
  );
}
