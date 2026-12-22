import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { schema } from "@/lib/db";
import {
  calculateMonthlyRentCharge,
  parseBusinessDate,
  requestHash,
  requireIdempotencyKey,
} from "@/server/rentas/domain";
import { calculateMidMonthRentAdjustment } from "@/server/rentas/proration";
import { calculateChargeBalance, computeChargeStatus } from "@/server/rentas/service";

describe("dominio financiero de rentas", () => {
  it("rechaza fechas inexistentes y acepta años bisiestos reales", () => {
    expect(() => parseBusinessDate("2026-02-31")).toThrowError(/no existe/);
    expect(() => parseBusinessDate("2026-2-03")).toThrowError(/YYYY-MM-DD/);
    expect(parseBusinessDate("2024-02-29").toISOString()).toBe("2024-02-29T00:00:00.000Z");
  });

  it("prorratea el primer y último mes sin desbordar el día 31", () => {
    const startDate = parseBusinessDate("2026-01-31");
    const endDate = parseBusinessDate("2026-03-31");
    const january = calculateMonthlyRentCharge({
      monthlyRentCents: 310_000, paymentDay: 31, startDate, endDate, year: 2026, monthIndex0: 0,
    });
    const february = calculateMonthlyRentCharge({
      monthlyRentCents: 310_000, paymentDay: 31, startDate, endDate, year: 2026, monthIndex0: 1,
    });
    expect(january).toMatchObject({ amountCents: 10_000, coveredDays: 1, totalDaysInMonth: 31 });
    expect(january?.dueDate.toISOString()).toBe("2026-01-31T00:00:00.000Z");
    expect(february).toMatchObject({ amountCents: 310_000, coveredDays: 28, totalDaysInMonth: 28 });
    expect(february?.dueDate.toISOString()).toBe("2026-02-28T00:00:00.000Z");
  });

  it("no cobra periodos fuera del contrato", () => {
    expect(calculateMonthlyRentCharge({
      monthlyRentCents: 100_000, paymentDay: 1,
      startDate: parseBusinessDate("2026-04-10"), endDate: parseBusinessDate("2026-04-20"),
      year: 2026, monthIndex0: 2,
    })).toBeNull();
  });

  it("limita el ajuste de renta al día de terminación", () => {
    const result = calculateMidMonthRentAdjustment({
      oldMonthlyCents: 300_000,
      newMonthlyCents: 310_000,
      effectiveDate: parseBusinessDate("2026-04-16"),
      contractEndDate: parseBusinessDate("2026-04-20"),
    });
    expect(result.remainingDays).toBe(5);
    expect(result.adjustmentCents).toBe(1_667);
  });

  it("calcula saldos parciales sin convertir un crédito en efectivo", () => {
    expect(calculateChargeBalance({
      amountCents: 100_000, paidCents: 25_000, incomingAppliedCents: 10_000, outgoingAppliedCents: 0,
    })).toBe(65_000);
    expect(calculateChargeBalance({
      amountCents: -20_000, paidCents: 0, incomingAppliedCents: 0, outgoingAppliedCents: 5_000,
    })).toBe(-15_000);
  });

  it("deriva parcial, pagado, atrasado, crédito y depósito aplicado", () => {
    const base = {
      storedStatus: "pendiente", kind: "mensual" as const, amountCents: 100_000,
      dueDate: parseBusinessDate("2026-01-01"), balanceCents: 75_000,
      paidCents: 25_000, incomingAppliedCents: 0, outgoingAppliedCents: 0,
      refundedCents: 0, now: parseBusinessDate("2026-01-02"),
    };
    expect(computeChargeStatus(base)).toBe("parcial");
    expect(computeChargeStatus({ ...base, balanceCents: 0 })).toBe("pagado");
    expect(computeChargeStatus({ ...base, paidCents: 0, balanceCents: 100_000, now: parseBusinessDate("2026-01-02") })).toBe("atrasado");
    expect(computeChargeStatus({ ...base, kind: "ajuste", amountCents: -20_000, balanceCents: -20_000 })).toBe("credito");
    expect(computeChargeStatus({
      ...base, kind: "deposito", paidCents: 100_000, balanceCents: 0, outgoingAppliedCents: 40_000,
    })).toBe("parcial");
    expect(computeChargeStatus({
      ...base, kind: "deposito", paidCents: 100_000, balanceCents: 0, outgoingAppliedCents: 100_000,
    })).toBe("aplicado");
    expect(computeChargeStatus({
      ...base, kind: "deposito", paidCents: 100_000, balanceCents: 0, refundedCents: 100_000,
    })).toBe("reembolsado");
  });

  it("genera hashes estables y exige claves de idempotencia válidas", () => {
    expect(requestHash({ amountCents: 100, method: "spei" }))
      .toBe(requestHash({ method: "spei", amountCents: 100 }));
    expect(() => requireIdempotencyKey(new Request("http://localhost", {
      headers: { "Idempotency-Key": "pago-2026-0001" },
    }))).not.toThrow();
    expect(() => requireIdempotencyKey(new Request("http://localhost"))).toThrowError(/Idempotency-Key/);
  });

  it("declara instantes con zona y registra la migración aditiva", () => {
    expect(schema.rentalContract.startDate.getSQLType()).toBe("timestamp with time zone");
    expect(schema.rentalContract.endDate.getSQLType()).toBe("timestamp with time zone");
    expect(schema.rentalCharge.dueDate.getSQLType()).toBe("timestamp with time zone");
    expect(schema.rentalPayment.paidAt.getSQLType()).toBe("timestamp with time zone");
    const root = path.resolve(import.meta.dirname, "..", "..");
    const journal = JSON.parse(readFileSync(path.join(root, "drizzle/meta/_journal.json"), "utf8")) as {
      entries: { idx: number; tag: string }[];
    };
    expect(journal.entries.find((entry) => entry.idx === 106)).toMatchObject({ tag: "0106_rentas_fase4" });
  });
});
