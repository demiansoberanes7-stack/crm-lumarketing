/**
 * Cálculo puro de prorrateo de renta por días calendario.
 *
 * Regla de negocio:
 * - Los cargos ya emitidos son inmutables (nunca se reescriben).
 * - Un cambio de tarifa a mitad de mes se prorratea por días calendario del mes
 *   y la diferencia se emite como un cargo de ajuste con clave idempotente.
 */

export function daysInMonthUTC(year: number, monthIndex0: number): number {
  return new Date(Date.UTC(year, monthIndex0 + 1, 0)).getUTCDate();
}

export function periodKeyFromDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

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

export function calculateMidMonthRentAdjustment(input: {
  oldMonthlyCents: number;
  newMonthlyCents: number;
  effectiveDate: Date;
}): ProrationResult {
  const year = input.effectiveDate.getUTCFullYear();
  const month = input.effectiveDate.getUTCMonth();
  const day = input.effectiveDate.getUTCDate();
  const totalDaysInMonth = daysInMonthUTC(year, month);
  // Incluye el día de entrada en vigor hasta el último día del mes
  const remainingDays = Math.max(0, totalDaysInMonth - day + 1);
  const diffMonthly = input.newMonthlyCents - input.oldMonthlyCents;
  const adjustmentCents = Math.round((diffMonthly * remainingDays) / totalDaysInMonth);

  const periodKey = periodKeyFromDate(input.effectiveDate);
  const effectiveDateIso = input.effectiveDate.toISOString().slice(0, 10);
  const idempotencyKey = `ajuste:${periodKey}:${effectiveDateIso}:${input.newMonthlyCents}`;

  return {
    periodKey,
    effectiveDateIso,
    totalDaysInMonth,
    remainingDays,
    oldDailyCents: Math.round(input.oldMonthlyCents / totalDaysInMonth),
    newDailyCents: Math.round(input.newMonthlyCents / totalDaysInMonth),
    adjustmentCents,
    idempotencyKey,
  };
}
