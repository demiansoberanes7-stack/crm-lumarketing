import { describe, expect, it } from "vitest";
import { nextPaymentDate } from "@/server/finances/debts";

describe("recurrencia de deudas", () => {
  it("avanza las frecuencias calendarizadas desde la fecha de vencimiento", () => {
    expect(nextPaymentDate("weekly", "2026-12-01")).toBe("2026-12-08");
    expect(nextPaymentDate("biweekly", "2026-12-01")).toBe("2026-12-15");
    expect(nextPaymentDate("annual", "2026-12-01")).toBe("2027-12-01");
  });

  it("ajusta los meses cortos y el intervalo personalizado", () => {
    expect(nextPaymentDate("monthly", "2027-01-31")).toBe("2027-02-28");
    expect(nextPaymentDate("custom", "2026-12-01", 2, "weeks")).toBe("2026-12-15");
    expect(nextPaymentDate("custom", "2026-12-01", 3, "months")).toBe("2027-03-01");
  });

  it("mantiene el pago único en su misma fecha", () => {
    expect(nextPaymentDate("once", "2026-12-01")).toBe("2026-12-01");
  });
});
