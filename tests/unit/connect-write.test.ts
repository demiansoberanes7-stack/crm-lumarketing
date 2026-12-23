import { describe, expect, it } from "vitest";
import { connectFeature, publicFeatures } from "@/lib/connect/catalog";
import { CONNECT_DEFAULT_PERMISSIONS, CONNECT_WRITE_PERMISSIONS } from "@/lib/connect/contract";
import { panelActionSchema, siteLeadSchema } from "@/server/connect/write";

describe("altas desde WordPress", () => {
  it("un sitio nuevo puede enviar datos, pero no editar ni borrar", () => {
    expect(CONNECT_DEFAULT_PERMISSIONS).toEqual(expect.arrayContaining([...CONNECT_WRITE_PERMISSIONS]));
    expect(CONNECT_DEFAULT_PERMISSIONS).not.toContain("record.update");
    expect(CONNECT_DEFAULT_PERMISSIONS).not.toContain("record.delete");
  });

  it("normaliza la solicitud del formulario y trata los campos vacíos como ausentes", () => {
    const lead = siteLeadSchema.parse({ name: " Ana López ", phone: "+52 1 664 123 4567", email: "", propertyId: "", message: "" });
    expect(lead).toMatchObject({ name: "Ana López", email: null, propertyId: null, message: null, consent: false });
    expect(lead.phone).toBe("5216641234567"); // createContact lo guarda como 52…
  });

  it.each([{ name: "A", phone: "526641234567" }, { name: "Ana", phone: "123" }, { name: "Ana", phone: "526641234567", email: "x" }])(
    "rechaza una solicitud inválida: %o",
    (input) => expect(siteLeadSchema.safeParse(input).success).toBe(false)
  );

  it("solo acepta las acciones del panel", () => {
    expect(panelActionSchema.safeParse({ action: "task", title: "Llamar", priority: "media" }).success).toBe(true);
    expect(panelActionSchema.safeParse({ action: "task", title: "Llamar", priority: "urgente" }).success).toBe(false);
    expect(panelActionSchema.safeParse({ action: "delete", id: "ct_1" }).success).toBe(false);
  });
});

describe("características públicas", () => {
  it("lee la operación con o sin acento", () => {
    expect(connectFeature({ Operación: "Renta" }, "operacion")).toBe("Renta");
    expect(connectFeature({ operacion: "Venta" }, "operacion")).toBe("Venta");
    expect(connectFeature({ Operación: " " }, "operacion")).toBe("");
  });

  it("no publica propietario, notas internas ni costos", () => {
    expect(publicFeatures({ Propietario: "X", "Notas internas": "X", Comisión: "5%", "Costo real": "1", _enlaceGoogleMaps: "https://x", Recámaras: "3" }))
      .toEqual({ Recámaras: "3" });
  });
});
