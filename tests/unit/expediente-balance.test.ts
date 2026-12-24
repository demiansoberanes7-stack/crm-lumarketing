import { describe, expect, it } from "vitest";
import { calcularBalance } from "@/lib/expediente-balance";
import { hasPermission } from "@/lib/auth/permissions";

describe("balance del expediente", () => {
  it("resta los gastos a la ganancia capturada", () => {
    expect(calcularBalance(8_500_000, 1_275_050)).toEqual({
      gananciaCents: 8_500_000,
      gastosCents: 1_275_050,
      utilidadCents: 7_224_950,
      margen: 85,
    });
  });

  it("sin ganancia capturada no inventa una pérdida", () => {
    expect(calcularBalance(null, 5_000)).toMatchObject({ utilidadCents: null, margen: null });
  });

  it("muestra la pérdida cuando los gastos superan la ganancia", () => {
    expect(calcularBalance(10_000, 15_000)).toMatchObject({ utilidadCents: -5_000, margen: -50 });
  });

  it("una ganancia de cero no divide entre cero", () => {
    expect(calcularBalance(0, 5_000)).toMatchObject({ utilidadCents: -5_000, margen: null });
  });

  it("solo administración tiene los permisos que protegen el balance", () => {
    for (const permission of ["finances:access", "expenses:access"] as const) {
      expect(hasPermission("owner", permission)).toBe(true);
      expect(hasPermission("admin", permission)).toBe(true);
      expect(hasPermission("member", permission)).toBe(false);
    }
  });
});
