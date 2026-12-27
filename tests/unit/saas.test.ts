import { describe, expect, it } from "vitest";
import { addPeriods, coverage, limitMessage, monthlyIncome, paymentSchema, planSchema, subscriptionState } from "@/lib/saas";

const TODAY = "2026-12-27";
const plan = { name: "Básico", priceCents: 49900, currency: "MXN", period: "mes", trialDays: 14, limits: { usuarios: 3, contactos: null, propiedades: 50 } };

describe("fechas de cobro", () => {
  it("suma meses sin saltarse febrero ni el año", () => {
    expect(addPeriods("2026-01-31", "mes", 1)).toBe("2026-02-28");
    expect(addPeriods("2028-01-31", "mes", 1)).toBe("2028-02-29");
    expect(addPeriods("2026-12-27", "mes", 1)).toBe("2027-01-27");
    expect(addPeriods("2026-11-30", "mes", 14)).toBe("2028-01-30");
    expect(addPeriods("2028-02-29", "anio", 1)).toBe("2029-02-28");
  });
  it("pagar antes no pierde días y pagar tarde cuenta desde hoy", () => {
    expect(coverage("2027-01-10", TODAY, "mes", 1)).toBe("2027-02-10");
    expect(coverage("2026-10-01", TODAY, "mes", 1)).toBe("2027-01-27");
    expect(coverage(null, TODAY, "anio", 1)).toBe("2027-12-27");
  });
});

describe("estado del negocio", () => {
  const state = (status: "prueba" | "activo" | "suspendido", paidUntil: string | null, trialEndsOn: string | null = null) => subscriptionState({ status, paidUntil, trialEndsOn }, TODAY).state;
  it("el último día cuenta completo", () => {
    expect(state("activo", TODAY)).toBe("por_vencer");
    expect(state("activo", "2026-12-26")).toBe("vencido");
    expect(state("activo", "2027-01-01")).toBe("por_vencer");
    expect(state("activo", "2027-01-02")).toBe("activo");
    expect(state("activo", null)).toBe("activo");
    expect(state("prueba", null, TODAY)).toBe("prueba");
    expect(state("prueba", null, "2026-12-26")).toBe("prueba_vencida");
    expect(state("suspendido", "2027-06-01")).toBe("suspendido");
    expect(subscriptionState(null, TODAY).state).toBe("sin_plan");
  });
});

describe("dinero", () => {
  const business = (state: "activo" | "vencido", priceCents: number, currency: string, period: "mes" | "anio") => ({ state, subscription: { priceCents, currency, period } }) as Parameters<typeof monthlyIncome>[0][number];
  it("no mezcla monedas, reparte el año y no cuenta a quien no paga", () => {
    expect(monthlyIncome([business("activo", 100000, "MXN", "mes"), business("activo", 1200000, "MXN", "anio"), business("vencido", 999, "MXN", "mes"), business("activo", 5000, "USD", "mes")]))
      .toEqual([{ currency: "MXN", cents: 200000 }, { currency: "USD", cents: 5000 }]);
  });
});

describe("lo que se acepta", () => {
  it("plan", () => {
    expect(planSchema.safeParse(plan).success).toBe(true);
    for (const bad of [{ ...plan, name: " " }, { ...plan, priceCents: -1 }, { ...plan, priceCents: 1.5 }, { ...plan, currency: "XXX" }, { ...plan, limits: { ...plan.limits, usuarios: 0 } }, { ...plan, otro: 1 }]) expect(planSchema.safeParse(bad).success).toBe(false);
  });
  it("pago", () => {
    const payment = { requestId: "12345678", amountCents: 100, method: "efectivo", paidOn: TODAY, periods: 1 };
    expect(paymentSchema.safeParse(payment).success).toBe(true);
    for (const bad of [{ ...payment, amountCents: 0 }, { ...payment, paidOn: "2026-02-30" }, { ...payment, periods: 0 }, { ...payment, method: "bitcoin" }]) expect(paymentSchema.safeParse(bad).success).toBe(false);
  });
  it("el mensaje del límite se entiende", () => {
    expect(limitMessage("Básico", "usuarios", 1)).toContain("permite 1 usuario y");
    expect(limitMessage("Básico", "contactos", 1500)).toContain("1,500 contactos");
  });
});
