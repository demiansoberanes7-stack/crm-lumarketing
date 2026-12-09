import { describe, expect, it } from "vitest";
import { renderContratoCorretaje, SECCIONES_CONTRATO } from "@/server/contratos/plantilla-corretaje";

describe("plantilla de contrato de corretaje", () => {
  it("sustituye los marcadores por los datos del cliente", () => {
    const texto = renderContratoCorretaje({
      COMPRADOR: "Juan Pérez",
      RFC_COMPRADOR: "PEPJ800101ABC",
      DOMICILIO: "Calle 1, Colonia Centro, C.P. 22000",
      TELEFONO: "6641234567",
      MONTO: "MXN 100,000",
    });
    expect(texto).toContain("Juan Pérez");
    expect(texto).toContain("PEPJ800101ABC");
    expect(texto).toContain("MXN 100,000");
    expect(texto).not.toContain("{{COMPRADOR}}");
    expect(texto).not.toContain("{{MONTO}}");
  });

  it("conserva la estructura de cláusulas de la plantilla", () => {
    const texto = renderContratoCorretaje({});
    expect(texto).toContain("D E C L A R A C I O N E S");
    expect(texto).toContain("C L A U S U L A S");
    expect(texto).toContain("PRIMERA. OBJETO DEL CONTRATO");
    expect(texto).toContain("NOVENA. RENUNCIA");
  });

  it("expone apartados anidados con los campos de la plantilla", () => {
    const claves = SECCIONES_CONTRATO.flatMap((seccion) => seccion.campos.map((campo) => campo.clave));
    expect(SECCIONES_CONTRATO.length).toBeGreaterThanOrEqual(5);
    expect(claves).toContain("COMPRADOR");
    expect(claves).toContain("RFC_COMPRADOR");
    expect(claves).toContain("CLAUSULAS_ADICIONALES");
    expect(SECCIONES_CONTRATO.some((seccion) => seccion.campos.some((campo) => campo.origen === "cliente"))).toBe(true);
  });
});
