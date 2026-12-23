import { describe, expect, it } from "vitest";
import { dashboardRange } from "@/server/dashboard/metrics";
import { fallbackCreateIntent, limpiarNombre } from "@/server/inicio/commands";
import { keepAwakeUrl } from "@/server/keep-awake";

describe("crear contacto sin IA", () => {
  it.each([
    ["crea contacto Juan Pérez 6641234567", "Juan Pérez"],
    ["crear contacto Juan Pérez con teléfono 664 123 4567", "Juan Pérez"],
    ["agrega un cliente Ana Ruiz, tel. +52 664 123 4567", "Ana Ruiz"],
    ["crea contacto Ana Ruiz", "Ana Ruiz"],
  ])("«%s» no mezcla el teléfono con el nombre", (frase, nombre) => {
    const intent = fallbackCreateIntent(frase);
    expect(limpiarNombre(intent?.nombre ?? "")).toBe(nombre);
    expect(Boolean(intent?.telefono)).toBe(/\d/.test(frase));
  });

  it("una tarea conserva el número en su título", () => {
    expect(fallbackCreateIntent("crea tarea llamar al 6641234567")?.titulo).toContain("6641234567");
  });
});

describe("período del Dashboard", () => {
  it("empieza a la medianoche del negocio, no a la de UTC", () => {
    // 20:00 del 21 en Tijuana: en UTC ya es 22.
    const now = new Date("2026-09-22T03:00:00Z");
    expect(dashboardRange("7d", now, "America/Tijuana").from.toISOString()).toBe("2026-09-15T07:00:00.000Z");
  });
});

describe("mantener despierto el servidor", () => {
  it("solo con la bandera encendida y una URL pública", () => {
    expect(keepAwakeUrl({ APP_BASE_URL: "https://crm.test" })).toBeNull();
    expect(keepAwakeUrl({ KEEP_AWAKE: "on", APP_BASE_URL: "http://localhost:3000" })).toBeNull();
    expect(keepAwakeUrl({ KEEP_AWAKE: "on", APP_BASE_URL: "https://crm.test" })).toBe("https://crm.test/api/health");
  });
});
