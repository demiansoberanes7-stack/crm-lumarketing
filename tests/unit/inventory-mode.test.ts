import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_INVENTORY_MODE, INVENTORY_MODES } from "@/lib/inventory-settings";

const RAIZ = path.resolve(import.meta.dirname, "..", "..");
const leer = (...rel: string[]) => readFileSync(path.join(RAIZ, ...rel), "utf8");

describe("modos de inventario", () => {
  it("ofrece productos, propiedades y modo mixto con compatibilidad hacia atrás", () => {
    expect(INVENTORY_MODES).toEqual(["ambos", "productos", "propiedades"]);
    expect(DEFAULT_INVENTORY_MODE).toBe("ambos");
  });

  it("la configuración persistida es por organización y owner-only al escribir", () => {
    const route = leer("src", "app", "api", "settings", "inventory", "route.ts");
    const service = leer("src", "server", "catalog", "inventory-settings.ts");
    expect(route).toContain('session.role !== "owner"');
    expect(service).toContain('metadata[KEY] = normalizeMode(mode)');
  });

  it("producto oculta filtros y atributos inmobiliarios y mantiene el cálculo de retorno", () => {
    const client = leer("src", "components", "catalog", "catalog-client.tsx");
    expect(client).toContain('const mode = compact ? "productos" : inventoryMode');
    expect(client).toContain("mode === \"productos\" ? product.tipo === \"producto\"");
    expect(client).toContain("{form.tipo === \"inmueble\" && (");
    expect(client).toContain("{form.tipo === \"producto\" && (");
    expect(client).toContain("<ProductCosts");
  });
});
