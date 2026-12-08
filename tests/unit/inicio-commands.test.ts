import { describe, expect, it } from "vitest";
import { limpiarNombre, limpiarTelefono } from "@/server/inicio/commands";

describe("limpieza de intenciones desde Inicio", () => {
  it("extrae solo el nombre del pedido escrito", () => {
    expect(limpiarNombre("otro prospecto se llama alex marin con numero 6645736947"))
      .toBe("alex marin");
    expect(limpiarNombre("crear contacto Juan Pérez")).toBe("Juan Pérez");
  });

  it("normaliza teléfonos mexicanos a dígitos con código de país", () => {
    expect(limpiarTelefono("6645736947")).toBe("526645736947");
    expect(limpiarTelefono("66645736947")).toBe("526645736947");
    expect(limpiarTelefono("+52 664 573 6947")).toBe("526645736947");
    expect(limpiarTelefono(undefined)).toBeUndefined();
  });
});
