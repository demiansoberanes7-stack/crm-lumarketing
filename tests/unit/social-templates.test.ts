import { describe, expect, it } from "vitest";
import type { LandingItem } from "@/lib/inventory-landing";
import { fillTemplate, socialTemplatesSchema, trackedLink } from "@/lib/social-posts";

const item = { title: "Casa Jacarandas", kind: "Casa en venta", location: "", price: "$4,850,000", specs: [{ label: "Recámaras", value: "3" }], description: "Con jardín.", code: "" } as unknown as LandingItem;

describe("plantillas de publicación", () => {
  it("llena los datos y quita el renglón de lo que falta", () => {
    expect(fillTemplate("¡Nueva!\n{nombre}\nZona: {zona}\nPrecio: {precio}\n\n{codigo}\n\n{caracteristicas}", item))
      .toBe("¡Nueva!\nCasa Jacarandas\nPrecio: $4,850,000\n\nRecámaras: 3");
  });

  it("un renglón con varios datos se queda si alguno existe", () => {
    expect(fillTemplate("{nombre} {zona}", item)).toBe("Casa Jacarandas");
  });

  it("rechaza datos que no existen, como el propietario", () => {
    const save = (body: string) => socialTemplatesSchema.safeParse({ templates: [{ id: "p123", name: "Venta", body }] }).success;
    expect(save("{nombre} {precio}")).toBe(true);
    expect(save("{propietario}")).toBe(false);
    expect(save("{constructor}")).toBe(false);
  });
});

describe("origen del enlace", () => {
  const own = "https://crm.ejemplo.mx";
  it("marca solo los enlaces propios que no traen origen", () => {
    expect(trackedLink("https://crm.ejemplo.mx/casa?a=x1", own)).toBe("https://crm.ejemplo.mx/casa?a=x1&utm_source=facebook");
    expect(trackedLink("https://crm.ejemplo.mx/casa?utm_source=volante", own)).toBe("https://crm.ejemplo.mx/casa?utm_source=volante");
    expect(trackedLink("https://otro.mx/casa", own)).toBe("https://otro.mx/casa");
    expect(trackedLink(null, own)).toBeNull();
  });
});
