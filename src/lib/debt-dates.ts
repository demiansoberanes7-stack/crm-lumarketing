/**
 * Fechas de pago de las deudas. Vive en `lib/` para que el formulario calcule en
 * el navegador el mismo calendario que después avanza el servidor.
 */
export const DEBT_FREQUENCIES = ["once", "weekly", "biweekly", "monthly", "annual", "custom"] as const;
export type DebtFrequency = (typeof DEBT_FREQUENCIES)[number];
export type IntervalUnit = "days" | "weeks" | "months";

const DAY_MS = 86_400_000;

/**
 * Suma meses a un `YYYY-MM-DD`; el 31 se ajusta al último día de los meses cortos.
 * `day` es el día pactado: sin él, una deuda del 31 pasaba al 28 en febrero y ya
 * no volvía al 31.
 */
export function addMonthsIso(iso: string, months: number, day?: number | null): string {
  const from = new Date(`${iso}T00:00:00.000Z`);
  if (Number.isNaN(from.getTime())) return iso;
  const y = from.getUTCFullYear();
  const m = from.getUTCMonth() + months;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(day ?? from.getUTCDate(), last))).toISOString().slice(0, 10);
}

export function nextPaymentDate(
  frequency: DebtFrequency,
  fromIso: string,
  customInterval?: number | null,
  customUnit?: IntervalUnit | null,
  paymentDay?: number | null
): string {
  const from = new Date(`${fromIso}T00:00:00.000Z`);
  if (Number.isNaN(from.getTime())) return fromIso;
  const addDays = (days: number) => new Date(from.getTime() + days * DAY_MS).toISOString().slice(0, 10);
  switch (frequency) {
    case "once": return fromIso;
    case "weekly": return addDays(7);
    case "biweekly": return addDays(14);
    case "monthly": return addMonthsIso(fromIso, 1, paymentDay);
    case "annual": return addMonthsIso(fromIso, 12, paymentDay);
    case "custom": {
      const amount = customInterval ?? 1;
      if (customUnit === "months") return addMonthsIso(fromIso, amount, paymentDay);
      return addDays(amount * (customUnit === "weeks" ? 7 : 1));
    }
  }
}
