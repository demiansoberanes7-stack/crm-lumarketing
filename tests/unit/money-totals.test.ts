import { describe, expect, it } from "vitest";
import { buildCredits, summarizeCredits } from "@/lib/cartera";
import { totalsByCurrency } from "@/lib/money-totals";

describe("totales por moneda", () => {
  it("no suma pesos con dólares y pone primero la moneda del negocio", () => {
    expect(totalsByCurrency("MXN", [{ monto: 100, currency: "USD" }, { monto: 500, currency: "MXN" }], [{ monto: 30, currency: "USD" }, { monto: 200, currency: "MXN" }])).toEqual([
      { currency: "MXN", ingresos: 500, egresos: 200, balance: 300 },
      { currency: "USD", ingresos: 100, egresos: 30, balance: 70 },
    ]);
  });

  it("sin movimientos dice cero en la moneda del negocio", () => {
    expect(totalsByCurrency("USD", [], [])).toEqual([{ currency: "USD", ingresos: 0, egresos: 0, balance: 0 }]);
  });

  it("de un crédito cancelado cuenta lo cobrado y ya no debe nada", () => {
    const contract = { id: "c", contactId: null, tenantName: "Ana", monthlyRent: 100, currency: "USD", status: "cancelado" };
    const charge = (id: string, paid: number, status: string) => ({ id, rentalContractId: "c", concept: id, totalAmount: 100, paidAmount: paid, currency: "USD", dueDate: "2026-01-01", status });
    const items = buildCredits([contract], [charge("a", 100, "pagado"), charge("b", 40, "cancelado"), charge("d", 0, "cancelado")], "2026-06-01");
    expect(items[0]).toMatchObject({ paid: 140, pending: 0, cancelled: true, currency: "USD" });
    expect(summarizeCredits(items).overdue.count).toBe(0);
  });
});
