import { createHash } from "node:crypto";
import { z } from "zod";

export const RENTAL_CURRENCIES = ["MXN", "USD"] as const;
export type RentalCurrency = (typeof RENTAL_CURRENCIES)[number];

export const PAYMENT_METHODS = ["spei", "efectivo", "tarjeta", "cheque", "otro"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const CHARGE_KINDS = ["mensual", "ajuste", "deposito"] as const;
export type ChargeKind = (typeof CHARGE_KINDS)[number];

export const CHARGE_STATUSES = [
  "pendiente",
  "parcial",
  "pagado",
  "atrasado",
  "credito",
  "aplicado",
  "cancelado",
  "reembolsado",
] as const;
export type ChargeStatus = (typeof CHARGE_STATUSES)[number];

export const ACTIVE_CONTRACT_STATUSES = ["vigente", "por_vencer", "vencido"] as const;

export class RentalError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "RentalError";
  }
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const PERIOD_KEY = /^\d{4}-(0[1-9]|1[0-2])$/;
const MAX_CENTS = Number.MAX_SAFE_INTEGER;

export const centsSchema = z.number().int().min(1).max(MAX_CENTS);
export const nonNegativeCentsSchema = z.number().int().min(0).max(MAX_CENTS);
export const periodKeySchema = z.string().regex(PERIOD_KEY, "Periodo inválido; usa YYYY-MM");

/** Una fecha de contrato es un día calendario, nunca una fecha flotante del host. */
export function parseBusinessDate(value: string | Date): Date {
  if (value instanceof Date) {
    if (!Number.isFinite(value.getTime())) {
      throw new RentalError(422, "invalid_date", "Fecha inválida");
    }
    return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
  }
  if (!DATE_ONLY.test(value)) {
    throw new RentalError(422, "invalid_date", "La fecha debe tener formato YYYY-MM-DD");
  }
  const [yearValue, monthValue, dayValue] = value.split("-").map(Number);
  const year = yearValue!;
  const month = monthValue!;
  const day = dayValue!;
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    throw new RentalError(422, "invalid_date", "La fecha no existe en el calendario");
  }
  return parsed;
}

export const businessDateSchema = z.string().regex(DATE_ONLY, "Usa el formato YYYY-MM-DD")
  .refine((value) => {
    try {
      parseBusinessDate(value);
      return true;
    } catch {
      return false;
    }
  }, "La fecha no existe en el calendario");

export function businessDateString(value: Date): string {
  return parseBusinessDate(value).toISOString().slice(0, 10);
}

export function parsePeriodKey(value: string): { year: number; monthIndex0: number } {
  if (!PERIOD_KEY.test(value)) {
    throw new RentalError(422, "invalid_period", "Periodo inválido; usa YYYY-MM");
  }
  const [yearValue, monthValue] = value.split("-").map(Number);
  const year = yearValue!;
  const month = monthValue!;
  return { year, monthIndex0: month - 1 };
}

export function periodKeyFromDate(date: Date): string {
  const normalized = parseBusinessDate(date);
  return `${normalized.getUTCFullYear()}-${String(normalized.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function daysInMonthUTC(year: number, monthIndex0: number): number {
  return new Date(Date.UTC(year, monthIndex0 + 1, 0)).getUTCDate();
}

export function utcDate(year: number, monthIndex0: number, day: number): Date {
  return new Date(Date.UTC(year, monthIndex0, day));
}

export function addUtcDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000);
}

export function clampDayToMonth(year: number, monthIndex0: number, day: number): number {
  return Math.min(day, daysInMonthUTC(year, monthIndex0));
}

/** Vencimiento dentro del periodo; nunca antes del inicio ni después del fin. */
export function chargeDueDate(input: {
  year: number;
  monthIndex0: number;
  paymentDay: number;
  startDate: Date;
  endDate: Date;
}): Date {
  const monthStart = utcDate(input.year, input.monthIndex0, 1);
  const monthEnd = utcDate(input.year, input.monthIndex0, daysInMonthUTC(input.year, input.monthIndex0));
  const scheduled = utcDate(
    input.year,
    input.monthIndex0,
    clampDayToMonth(input.year, input.monthIndex0, input.paymentDay)
  );
  const effectiveStart = scheduled < input.startDate ? input.startDate : scheduled;
  const effectiveEnd = effectiveStart > input.endDate ? input.endDate : effectiveStart;
  return effectiveEnd < monthStart ? monthStart : effectiveEnd > monthEnd ? monthEnd : effectiveEnd;
}

export type RentCoverage = {
  periodKey: string;
  amountCents: number;
  coveredDays: number;
  totalDaysInMonth: number;
  dueDate: Date;
};

/** Calcula el cargo de un mes cubierto por el contrato, incluyendo meses parciales. */
export function calculateMonthlyRentCharge(input: {
  monthlyRentCents: number;
  paymentDay: number;
  startDate: Date;
  endDate: Date;
  year: number;
  monthIndex0: number;
}): RentCoverage | null {
  const totalDaysInMonth = daysInMonthUTC(input.year, input.monthIndex0);
  const monthStart = utcDate(input.year, input.monthIndex0, 1);
  const monthEnd = utcDate(input.year, input.monthIndex0, totalDaysInMonth);
  const coveredStart = input.startDate > monthStart ? input.startDate : monthStart;
  const coveredEnd = input.endDate < monthEnd ? input.endDate : monthEnd;
  if (coveredEnd < coveredStart) return null;
  const coveredDays = Math.round((coveredEnd.getTime() - coveredStart.getTime()) / 86_400_000) + 1;
  const amountCents = Math.round((input.monthlyRentCents * coveredDays) / totalDaysInMonth);
  return {
    periodKey: `${input.year}-${String(input.monthIndex0 + 1).padStart(2, "0")}`,
    amountCents,
    coveredDays,
    totalDaysInMonth,
    dueDate: chargeDueDate({
      year: input.year,
      monthIndex0: input.monthIndex0,
      paymentDay: input.paymentDay,
      startDate: input.startDate,
      endDate: input.endDate,
    }),
  };
}

export function assertPositiveMoney(amountCents: number, label = "El importe"): void {
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0) {
    throw new RentalError(422, "invalid_amount", `${label} debe ser un entero positivo en centavos`);
  }
}

export function assertNonNegativeMoney(amountCents: number, label = "El importe"): void {
  if (!Number.isSafeInteger(amountCents) || amountCents < 0) {
    throw new RentalError(422, "invalid_amount", `${label} debe ser un entero no negativo en centavos`);
  }
}

export function requireIdempotencyKey(request: Request): string {
  const value = request.headers.get("Idempotency-Key")?.trim() ?? "";
  if (value.length < 8 || value.length > 160 || !/^[A-Za-z0-9._:-]+$/.test(value)) {
    throw new RentalError(
      422,
      "idempotency_key_required",
      "Envía Idempotency-Key de 8 a 160 caracteres [A-Za-z0-9._:-]"
    );
  }
  return value;
}

/** Hash canónico del request; evita reutilizar una clave con otro importe o método. */
export function requestHash(value: unknown): string {
  const canonical = JSON.stringify(value, Object.keys(value ?? {}).sort());
  return createHash("sha256").update(canonical).digest("hex");
}

export function isPaymentMethod(value: string): value is PaymentMethod {
  return (PAYMENT_METHODS as readonly string[]).includes(value);
}
