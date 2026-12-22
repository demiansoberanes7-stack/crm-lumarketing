import {
  assertPositiveMoney,
  daysInMonthUTC,
  parseBusinessDate,
  periodKeyFromDate,
  utcDate,
} from "./domain";

export { daysInMonthUTC, periodKeyFromDate } from "./domain";

export type ProrationResult = {
  periodKey: string;
  effectiveDateIso: string;
  totalDaysInMonth: number;
  remainingDays: number;
  oldDailyCents: number;
  newDailyCents: number;
  adjustmentCents: number;
  idempotencyKey: string;
};

/**
 * Ajuste por días calendario desde la fecha efectiva hasta el fin del mes.
 * El día de entrada en vigor se incluye. Si el contrato termina antes, el
 * ajuste se limita a los días realmente cubiertos.
 */
export function calculateMidMonthRentAdjustment(input: {
  oldMonthlyCents: number;
  newMonthlyCents: number;
  effectiveDate: Date;
  contractEndDate?: Date;
}): ProrationResult {
  assertPositiveMoney(input.oldMonthlyCents, "La renta anterior");
  assertPositiveMoney(input.newMonthlyCents, "La renta nueva");
  const effectiveDate = parseBusinessDate(input.effectiveDate);
  const year = effectiveDate.getUTCFullYear();
  const month = effectiveDate.getUTCMonth();
  const totalDaysInMonth = daysInMonthUTC(year, month);
  const monthEnd = utcDate(year, month, totalDaysInMonth);
  const coveredEnd = input.contractEndDate && input.contractEndDate < monthEnd
    ? parseBusinessDate(input.contractEndDate)
    : monthEnd;
  const remainingDays = Math.max(0, Math.round((coveredEnd.getTime() - effectiveDate.getTime()) / 86_400_000) + 1);
  const diffMonthly = input.newMonthlyCents - input.oldMonthlyCents;
  const adjustmentCents = Math.round((diffMonthly * remainingDays) / totalDaysInMonth);
  const periodKey = periodKeyFromDate(effectiveDate);
  const effectiveDateIso = effectiveDate.toISOString().slice(0, 10);

  return {
    periodKey,
    effectiveDateIso,
    totalDaysInMonth,
    remainingDays,
    oldDailyCents: Math.round(input.oldMonthlyCents / totalDaysInMonth),
    newDailyCents: Math.round(input.newMonthlyCents / totalDaysInMonth),
    adjustmentCents,
    idempotencyKey: `ajuste:${periodKey}:${effectiveDateIso}:${input.newMonthlyCents}`,
  };
}
