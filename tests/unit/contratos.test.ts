import { describe, expect, it } from "vitest";
import { camposPendientes, camposPendientesColaboracion, renderContratoColaboracion, renderContratoCorretaje, SECCIONES_CONTRATO } from "@/server/contratos/plantilla-corretaje";

describe("plantilla de contrato de corretaje", () => {
  it("sustituye los marcadores por los datos del cliente", () => {
    const texto = renderContratoCorretaje({
      COMPRADOR: "Juan Pérez",
      RFC_COMPRADOR: "PEPJ800101ABC",
      DOMICILIO: "Calle 1, Colonia Centro, C.P. 22000",
      TELEFONO: "6641234567",
      MONEDA: "MXN",
      MONTO: "100,000",
    });
    expect(texto).toContain("Juan Pérez");
    expect(texto).toContain("PEPJ800101ABC");
    expect(texto).toContain("cien mil pesos 00/100 centavos");
    expect(texto).not.toContain("{{COMPRADOR}}");
    expect(texto).not.toContain("{{MONTO}}");
  });

  it("conserva la estructura de cláusulas de la plantilla", () => {
    const texto = renderContratoCorretaje({});
    expect(texto).toContain("DECLARACIONES");
    expect(texto).toContain("CLÁUSULAS");
    expect(texto).toContain("PRIMERA. OBJETO.");
    expect(texto).toContain("SEXTA. JURISDICCIÓN.");
    expect(texto).toContain("[PENDIENTE: NOMBRE LEGAL DE LA CORREDORA]");
    expect(texto).not.toContain("Tijuana");
    expect(texto).not.toContain("GEORGINA LUGO");
  });

  it("expone apartados anidados con los campos de la plantilla", () => {
    const claves = SECCIONES_CONTRATO.flatMap((seccion) => seccion.campos.map((campo) => campo.clave));
    expect(SECCIONES_CONTRATO.length).toBeGreaterThanOrEqual(5);
    expect(claves).toContain("COMPRADOR");
    expect(claves).toContain("RFC_COMPRADOR");
    expect(claves).toContain("CLAUSULAS_ADICIONALES");
    expect(SECCIONES_CONTRATO.some((seccion) => seccion.campos.some((campo) => campo.origen === "cliente"))).toBe(true);
  });

  it("marca los campos vacíos o inválidos para su llenado", () => {
    const datos = { COMPRADOR: "Luis Iván", RFC_COMPRADOR: "nnnnnnnnnn", NACIMIENTO: "" };
    const pendientes = camposPendientes(datos);
    expect(pendientes.map((campo) => campo.clave)).toEqual(
      expect.arrayContaining(["RFC_COMPRADOR", "NACIMIENTO", "MONTO"])
    );
    const texto = renderContratoCorretaje(datos);
    expect(texto).toContain("[PENDIENTE: RFC DEL COMPRADOR]");
    expect(texto).toContain("[PENDIENTE: FECHA DE NACIMIENTO]");
    expect(texto).not.toContain("nnnnnnnnnn");
  });

  it("formatea fechas y montos con formato legal mexicano", () => {
    const texto = renderContratoCorretaje({
      COMPRADOR: "Juan Pérez",
      RFC_COMPRADOR: "PEPJ800101ABC",
      NACIMIENTO: "1989-11-20",
      MONEDA: "MXN",
      MONTO: "2300000",
      ENGANCHE: "138000",
      SALDO: "2162000",
    });
    expect(texto).toContain("20 de noviembre de 1989");
    expect(texto).toContain("dos millones trescientos mil pesos 00/100 centavos");
  });

  it("genera el convenio formal de colaboración con participantes y reparto", () => {
    const texto = renderContratoColaboracion({
      PARTICIPANTE_VICTOR: "Victor",
      PARTICIPANTE_EFRAIN: "Efraín",
      PARTICIPANTE_AXEL: "Axel",
      NOMBRE_OPERACION: "Lumark Group",
      GIRO_OPERACION: "servicios inmobiliarios",
      DOMICILIO_OPERACION: "Tijuana, Baja California",
      CIUDAD: "Tijuana, Baja California",
      PORCENTAJE_VICTOR: "33.3333",
      PORCENTAJE_EFRAIN: "33.3334",
      PORCENTAJE_AXEL: "33.3333",
      FECHA_FIRMA: "2026-12-10",
    });
    expect(texto).toContain("CONVENIO PRIVADO DE COLABORACIÓN EMPRESARIAL");
    expect(texto).toContain("Victor");
    expect(texto).toContain("33.3333%");
    expect(texto).toContain("33.3334%");
    expect(camposPendientesColaboracion({})).toHaveLength(11);
  });
});
