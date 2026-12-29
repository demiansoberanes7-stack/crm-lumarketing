/**
 * Un total por moneda. Nunca se convierte ni se suma pesos con dólares: el tipo
 * de cambio cambia cada día y un total mezclado no se puede cuadrar.
 */
export type CurrencyTotals = { currency: string; ingresos: number; egresos: number; balance: number };

type Amount = { monto: number; currency: string };

/** La moneda del negocio va primero y siempre está, aunque no tenga movimientos. */
export function totalsByCurrency(main: string, ingresos: Amount[], egresos: Amount[]): CurrencyTotals[] {
  const totals = new Map<string, CurrencyTotals>([[main, { currency: main, ingresos: 0, egresos: 0, balance: 0 }]]);
  const of = (currency: string) => {
    const row = totals.get(currency) ?? { currency, ingresos: 0, egresos: 0, balance: 0 };
    totals.set(currency, row);
    return row;
  };
  for (const item of ingresos) of(item.currency).ingresos += item.monto;
  for (const item of egresos) of(item.currency).egresos += item.monto;
  for (const row of totals.values()) row.balance = row.ingresos - row.egresos;
  const [first, ...rest] = totals.values();
  return [first!, ...rest.sort((a, b) => a.currency.localeCompare(b.currency))];
}

/** Las que se eligen al capturar. Otra que ya venga guardada se conserva. */
export const CAPTURE_CURRENCIES = ["MXN", "USD"] as const;

export const CURRENCY_LABELS: Record<string, string> = { MXN: "Pesos (MXN)", USD: "Dólares (USD)" };
