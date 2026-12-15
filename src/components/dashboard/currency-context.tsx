"use client";

import { createContext, useContext } from "react";

export type DashboardCurrency = "MXN" | "USD";

type CurrencyContextValue = {
  currency: DashboardCurrency;
  usdMxnRate: number | null;
  formatCurrency: (cents: number) => string;
};

const CurrencyContext = createContext<CurrencyContextValue>({
  currency: "MXN",
  usdMxnRate: null,
  formatCurrency: (cents) => new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(cents / 100),
});

export const DashboardCurrencyProvider = CurrencyContext.Provider;

export function useDashboardCurrency(): CurrencyContextValue {
  return useContext(CurrencyContext);
}

export function dashboardCurrencyValue(cents: number, currency: DashboardCurrency, usdMxnRate: number | null): string {
  const amount = currency === "USD" && usdMxnRate && usdMxnRate > 0 ? cents / 100 / usdMxnRate : cents / 100;
  return new Intl.NumberFormat("es-MX", { style: "currency", currency }).format(amount);
}
