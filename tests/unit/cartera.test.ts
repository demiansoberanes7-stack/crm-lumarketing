import { describe, expect, it } from "vitest";
import { buildCredits, debtDue, relativeDay, summarizeCredits, summarizeDebts, type ChargeLike, type DebtLike } from "@/lib/cartera";
import { addMonthsIso } from "@/lib/debt-dates";

const TODAY = "2026-12-23";
const debt = (over: Partial<DebtLike> = {}): DebtLike => ({
  status: "pendiente", originalAmount: 850_000, remainingAmount: 850_000, paymentAmount: 85_000,
  currency: "MXN", nextPaymentDate: null, dueDate: null, ...over,
});
const charge = (over: Partial<ChargeLike> = {}): ChargeLike => ({
  id: "ch", rentalContractId: null, contactName: "Ana", concept: "Seguro", totalAmount: 100_000,
  paidAmount: 0, dueDate: "2027-01-05T12:00:00.000Z", status: "pendiente", ...over,
});

describe("deudas", () => {
  it("cuenta cada deuda una sola vez: vencida o próxima, nunca las dos", () => {
    const summary = summarizeDebts([debt({ nextPaymentDate: "2026-12-01", dueDate: "2026-12-10" })], TODAY);
    expect(summary.overdue.count).toBe(1);
    expect(summary.upcoming.count).toBe(0);
    expect(summary.overdue.amount).toEqual({ MXN: 850_000 });
  });

  it("un abono atrasado está vencido aunque no haya fecha límite, y solo por el abono", () => {
    expect(debtDue(debt({ nextPaymentDate: "2026-12-20" }), TODAY)).toEqual({ state: "vencido", date: "2026-12-20", amount: 85_000 });
  });

  it("hoy todavía no está vencido", () => {
    expect(debtDue(debt({ nextPaymentDate: TODAY }), TODAY).state).toBe("proximo");
  });

  it("no sugiere más que el saldo ni cuenta lo pagado", () => {
    expect(debtDue(debt({ remainingAmount: 30_000, nextPaymentDate: "2027-01-01" }), TODAY).amount).toBe(30_000);
    expect(summarizeDebts([debt({ status: "pagada", remainingAmount: 0, dueDate: "2026-01-01" })], TODAY).pending).toEqual({});
  });

  it("no suma pesos con dólares", () => {
    expect(summarizeDebts([debt(), debt({ currency: "USD" })], TODAY).pending).toEqual({ MXN: 850_000, USD: 850_000 });
  });
});

describe("crédito", () => {
  const contract = { id: "rc", contactId: "ct", contactName: "Ana", tenantName: "Ana", monthlyRent: 100_000, currency: "MXN" };

  it("propone cobrar el pago pendiente más antiguo, no el último", () => {
    const [item] = buildCredits([contract], [
      charge({ id: "feb", rentalContractId: "rc", dueDate: "2027-02-05T12:00:00.000Z" }),
      charge({ id: "ene", rentalContractId: "rc" }),
      charge({ id: "dic", rentalContractId: "rc", dueDate: "2026-12-05T12:00:00.000Z", paidAmount: 100_000, status: "pagado" }),
    ], TODAY);
    expect(item?.next?.id).toBe("ene");
    expect(item?.pending).toBe(200_000);
  });

  it("incluye los cobros sin crédito y pone primero lo vencido", () => {
    const items = buildCredits([contract], [
      charge({ id: "ene", rentalContractId: "rc" }),
      charge({ id: "suelto", dueDate: "2026-12-01T12:00:00.000Z", paidAmount: 40_000, status: "parcial" }),
      charge({ id: "cancelado", status: "cancelado" }),
    ], TODAY);
    expect(items.map((item) => item.id)).toEqual(["suelto", "rc"]);
    const summary = summarizeCredits(items);
    expect(summary.pending).toEqual({ MXN: 160_000 });
    expect(summary.overdue).toEqual({ count: 1, amount: { MXN: 60_000 } });
    expect(summary.upcoming).toEqual({ count: 1, amount: { MXN: 100_000 } });
  });
});

it("fechas legibles y meses cortos", () => {
  expect(relativeDay("2026-12-24", TODAY)).toBe("mañana");
  expect(relativeDay("2026-12-20", TODAY)).toBe("hace 3 días");
  expect(addMonthsIso("2027-01-31", 1)).toBe("2027-02-28");
  expect(addMonthsIso("2026-12-15", 11)).toBe("2027-11-15");
});
