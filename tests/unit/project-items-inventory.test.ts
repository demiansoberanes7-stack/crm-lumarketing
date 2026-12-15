import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createItemSchema, updateItemSchema } from "@/lib/project-contract";

const read = (...parts: string[]) => readFileSync(path.join(process.cwd(), ...parts), "utf8");

describe("partidas de proyecto desde inventario", () => {
  it("acepta una referencia de catálogo y moneda al crear, pero no permite cambiar el vínculo al editar", () => {
    const payload = { productId: "cat_123", name: "Servicio de instalación", quantity: 2, unitPrice: 25000, currency: "MXN" };
    expect(createItemSchema.safeParse(payload).success).toBe(true);
    expect(createItemSchema.safeParse({ ...payload, currency: "MX" }).success).toBe(false);
    expect(updateItemSchema.safeParse({ productId: "cat_otra" }).success).toBe(false);
    expect(updateItemSchema.safeParse({ unitPrice: 27000 }).success).toBe(true);
  });

  it("la UI deja elegir inventario o captura manual y muestra las partidas antes del formulario", () => {
    const detail = read("src", "components", "projects", "project-detail.tsx");
    const items = read("src", "components", "projects", "project-items-card.tsx");
    const orderedSections = [
      "Avance del proyecto",
      "Kanban de tareas",
      "<ProjectItemsCard",
      "Etapas del proyecto",
      "id=\"nueva-tarea\"",
      "Resumen de tareas",
      "Historial de etapas",
      "<ProjectQuotesCard",
    ].map((selector) => detail.indexOf(selector));
    expect(orderedSections.every((index) => index >= 0)).toBe(true);
    expect(orderedSections).toEqual([...orderedSections].sort((a, b) => a - b));
    expect(items).toContain('"/api/catalog?limit=500"');
    expect(items).toContain('item.available &&');
    expect(items).toContain("Captura manual");
    expect(items).toContain("Seleccionar del inventario");
  });

  it("verifica organización y disponibilidad al tomar el producto en el servidor", () => {
    const service = read("src", "server", "projects", "items.ts");
    expect(service).toContain("scoped(schema.catalogProduct.organizationId, organizationId)");
    expect(service).toContain("!product.available");
    expect(service).toContain("product?.price");
    expect(service).toContain("product?.currency");
  });
});
