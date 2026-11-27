import { describe, expect, it } from "vitest";
import {
  calculateMidMonthRentAdjustment,
  daysInMonthUTC,
  periodKeyFromDate,
} from "@/server/rentas/proration";

describe("prorrateo de rentas", () => {
  it("calcula días del mes incluyendo febrero bisiesto y no bisiesto", () => {
    expect(daysInMonthUTC(2024, 1)).toBe(29); // febrero 2024
    expect(daysInMonthUTC(2025, 1)).toBe(28); // febrero 2025
    expect(daysInMonthUTC(2026, 3)).toBe(30); // abril 2026
    expect(daysInMonthUTC(2026, 0)).toBe(31); // enero 2026
  });

  it("genera periodKey YYYY-MM en UTC", () => {
    expect(periodKeyFromDate(new Date("2026-03-15T12:00:00Z"))).toBe("2026-03");
    expect(periodKeyFromDate(new Date("2026-11-01T00:00:00Z"))).toBe("2026-11");
  });

  it("calcula ajuste prorrateado cuando cambia la renta a mitad de mes", () => {
    // Mes de 30 días (abril), cambio el día 16 => 15 días restantes (16..30 inclusive)
    const result = calculateMidMonthRentAdjustment({
      oldMonthlyCents: 1_000_000, // $10,000
      newMonthlyCents: 1_200_000, // $12,000
      effectiveDate: new Date("2026-04-16T00:00:00Z"),
    });

    expect(result.periodKey).toBe("2026-04");
    expect(result.totalDaysInMonth).toBe(30);
    expect(result.remainingDays).toBe(15);
    expect(result.adjustmentCents).toBe(100_000);
  });

  it("calcula ajuste cuando la fecha efectiva es el día 1 (mes completo)", () => {
    const result = calculateMidMonthRentAdjustment({
      oldMonthlyCents: 1_000_000,
      newMonthlyCents: 1_300_000,
      effectiveDate: new Date("2026-05-01T00:00:00Z"),
    });

    expect(result.totalDaysInMonth).toBe(31);
    expect(result.remainingDays).toBe(31);
    expect(result.adjustmentCents).toBe(300_000);
  });
});
