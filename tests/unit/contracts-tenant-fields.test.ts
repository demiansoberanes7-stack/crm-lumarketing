import { describe, expect, it } from "vitest";
import { DEFAULT_BUSINESS_SETTINGS } from "@/lib/business-settings";
import { withTenantContractFields } from "@/server/contratos/tenant-fields";

describe("partes del contrato ligadas al tenant activo", () => {
  it("sobrescribe los datos de la empresa con el entorno autenticado", () => {
    const fields = withTenantContractFields({
      COMPRADOR: "Parte compradora",
      CORREDORA: "Cliente de otro negocio",
      RFC_CORREDORA: "RFC-OTRO",
    }, {
      ...DEFAULT_BUSINESS_SETTINGS,
      companyName: "Negocio activo",
      rfc: "RFC-ACTIVO",
      legalRepresentativeName: "Representante activo",
      address: "Domicilio activo",
      phone: "5550000000",
    });

    expect(fields.COMPRADOR).toBe("Parte compradora");
    expect(fields.CORREDORA).toBe("Negocio activo");
    expect(fields.RFC_CORREDORA).toBe("RFC-ACTIVO");
    expect(fields.REPRESENTANTE_CORREDORA).toBe("Representante activo");
    expect(fields.DOMICILIO_CORREDORA).toBe("Domicilio activo");
    expect(fields.TELEFONOS_CORREDORA).toBe("5550000000");
  });
});
