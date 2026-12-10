import { describe, expect, it } from "vitest";
import { camposPendientes, camposPendientesColaboracion, renderContratoColaboracion, renderContratoCorretaje, SECCIONES_CONTRATO } from "@/server/contratos/plantilla-corretaje";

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
    expect(texto).toContain("CIEN MIL PESOS 00/100 M.N.");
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

  it("marca los campos vacíos o inválidos para su llenado", () => {
    const datos = { COMPRADOR: "Luis Iván", RFC_COMPRADOR: "nnnnnnnnnn", NACIMIENTO: "" };
    const pendientes = camposPendientes(datos);
    expect(pendientes.map((campo) => campo.clave)).toEqual(
      expect.arrayContaining(["RFC_COMPRADOR", "NACIMIENTO", "MONTO"])
    );
    const texto = renderContratoCorretaje(datos);
    expect(texto).toContain("[FALTA: RFC DEL COMPRADOR]");
    expect(texto).toContain("[FALTA: FECHA DE NACIMIENTO]");
    expect(texto).not.toContain("nnnnnnnnnn");
  });

  it("formatea fechas y montos con formato legal mexicano", () => {
    const texto = renderContratoCorretaje({
      COMPRADOR: "Juan Pérez",
      RFC_COMPRADOR: "PEPJ800101ABC",
      NACIMIENTO: "1989-11-20",
      MONTO: "2300000",
      ENGANCHE: "138000",
      SALDO: "2162000",
    });
    expect(texto).toContain("20 de noviembre de 1989");
    expect(texto).toContain("DOS MILLONES TRESCIENTOS MIL PESOS 00/100 M.N.");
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
      FECHA_FIRMA: "10",
      MES_FIRMA: "diciembre",
      ANIO_FIRMA: "2026",
    });
    expect(texto).toContain("CONVENIO PRIVADO DE COLABORACIÓN EMPRESARIAL");
    expect(texto).toContain("Victor");
    expect(texto).toContain("33.3333 %");
    expect(camposPendientesColaboracion({})).toHaveLength(10);
  });
});
