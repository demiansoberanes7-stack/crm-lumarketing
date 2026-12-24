import { describe, expect, it } from "vitest";
import { contractDataSchema, contractFieldsFromContact, updateContractData } from "@/lib/contract-client-data";
import { camposPendientes, renderContratoCorretaje, SECCIONES_CONTRATO } from "@/server/contratos/plantilla-corretaje";

const contacto = {
  name: "Juan Pérez", phone: "526641234567", notes: null, rfc: "PEPJ800101ABC", address: "Calle 1, Centro",
  birthDate: "1980-01-01", birthPlace: "Tijuana", occupation: "Contador", maritalStatus: "Casado",
  contractData: {
    EMPRESA: "INFONAVIT", INMUEBLE: "Casa en Villa del Sol", MONTO: "1,500,000.00", MONEDA: "MXN", ENGANCHE: "150,000.00",
    SALDO: "1,350,000.00", FECHA_LIMITE: "2027-03-01", VIGENCIA: "2027-06-01", CIUDAD: "Tijuana",
    ESTADO_JURISDICCION: "Baja California", FECHA_FIRMA: "2027-01-10", TESTIGO_UNO: "Ana Ruiz", TESTIGO_DOS: "Luis Gil",
  },
};
const negocio = {
  CORREDORA: "ARVEO", RFC_CORREDORA: "ARV010101AB1", DOMICILIO_CORREDORA: "Av. Uno 1", TELEFONOS_CORREDORA: "6640000000",
};

describe("datos del cliente para el contrato", () => {
  it("cubre todos los campos de la plantilla que no son del negocio", () => {
    const disponibles = new Set(Object.keys(contractFieldsFromContact(contacto)));
    const faltan = SECCIONES_CONTRATO.flatMap((s) => s.campos).filter((c) => c.origen !== "negocio" && !disponibles.has(c.clave));
    expect(faltan).toEqual([]);
    expect(disponibles.has("MONEDA")).toBe(true);
  });

  it("un cliente completo llena el contrato sin pendientes", () => {
    const campos = { ...negocio, ...contractFieldsFromContact(contacto) };
    expect(camposPendientes(campos)).toEqual([]);
    expect(renderContratoCorretaje(campos)).not.toContain("[PENDIENTE");
  });

  it("toma RFC y domicilio de las notas en fichas antiguas", () => {
    const campos = contractFieldsFromContact({ name: "Eva", phone: null, notes: "RFC: EVAA800101AB1\nDomicilio: Calle 5" });
    expect(campos).toMatchObject({ RFC_COMPRADOR: "EVAA800101AB1", DOMICILIO: "Calle 5", MONTO: "" });
  });

  it("calcula el saldo y respeta el escrito a mano", () => {
    let datos = updateContractData({}, "MONTO", "1,500,000");
    expect(datos.SALDO).toBe("");
    datos = updateContractData(datos, "ENGANCHE", "150000");
    expect(datos.SALDO).toBe("1,350,000.00");
    datos = updateContractData(datos, "MONTO", "1000000");
    expect(datos.SALDO).toBe("850,000.00");
    datos = updateContractData(datos, "SALDO", "800,000");
    expect(updateContractData(datos, "ENGANCHE", "1").SALDO).toBe("800,000");
  });

  it("no calcula un saldo negativo", () => {
    expect(updateContractData({ MONTO: "100" }, "ENGANCHE", "200").SALDO).toBe("");
  });

  it("descarta vacíos y rechaza claves ajenas o textos fuera de límite", () => {
    expect(contractDataSchema.parse({ CIUDAD: " Tijuana ", MONTO: " " })).toEqual({ CIUDAD: "Tijuana" });
    expect(contractDataSchema.safeParse({ CORREDORA: "otra" }).success).toBe(false);
    expect(contractDataSchema.safeParse({ TESTIGO_UNO: "x".repeat(81) }).success).toBe(false);
  });
});
