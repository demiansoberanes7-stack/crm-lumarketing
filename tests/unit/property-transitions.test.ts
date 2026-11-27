import { describe, expect, it } from "vitest";
import { validateListingTransition } from "@/server/propiedades/transitions";

describe("transiciones de publicaciones inmobiliarias", () => {
  it.each([
    ["borrador", "activa", "venta"],
    ["borrador", "retirada", "renta"],
    ["activa", "apartada", "venta"],
    ["activa", "vendida", "venta"],
    ["apartada", "vendida", "venta"],
    ["apartada", "retirada", "renta"],
  ] as const)("permite %s → %s en operación %s", (from, to, operation) => {
    expect(validateListingTransition({ from, to, operation })).toEqual({ ok: true });
  });

  it.each([
    ["vendida", "activa", "venta"],
    ["rentada", "activa", "renta"],
    ["borrador", "vendida", "venta"],
    ["activa", "borrador", "renta"],
  ] as const)("rechaza %s → %s en operación %s", (from, to, operation) => {
    expect(validateListingTransition({ from, to, operation })).toEqual({
      ok: false,
      code: "invalid_transition",
    });
  });

  it("requiere motivo para liberar una reserva y reabrir una publicación", () => {
    expect(validateListingTransition({ from: "apartada", to: "activa", operation: "venta" })).toEqual({
      ok: false,
      code: "reason_required",
    });
    expect(validateListingTransition({ from: "retirada", to: "borrador", operation: "venta" })).toEqual({
      ok: false,
      code: "reason_required",
    });
    expect(
      validateListingTransition({
        from: "retirada",
        to: "activa",
        operation: "venta",
        reason: "Se reactivó por instrucción del dueño",
      })
    ).toEqual({ ok: true });
  });

  it("valida que vendida sea venta y rentada espere contrato activo", () => {
    expect(validateListingTransition({ from: "activa", to: "vendida", operation: "renta" })).toEqual({
      ok: false,
      code: "operation_mismatch",
    });
    expect(validateListingTransition({ from: "activa", to: "rentada", operation: "renta" })).toEqual({
      ok: false,
      code: "contract_required",
    });
    expect(
      validateListingTransition({
        from: "activa",
        to: "rentada",
        operation: "renta",
        contractActivated: true,
      })
    ).toEqual({ ok: true });
  });
});
