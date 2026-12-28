import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const read = (...parts: string[]) => readFileSync(path.join(ROOT, ...parts), "utf8");

describe("responsividad del editor y detalle de propiedades", () => {
  it("guía por pasos y muestra las secciones en una sola fila", () => {
    const client = read("src", "components", "catalog", "catalog-client.tsx");
    expect(client).toContain("form-dialog-pills");
    expect(client).toContain("Paso {FORM_STEPS.findIndex");
  });

  it("da al enlace de Google Maps un foco visible coherente y contenido", () => {
    const inspector = read("src", "components", "catalog", "inventory-inspector.tsx");
    expect(inspector).toContain("focus-visible:outline-none");
    expect(inspector).toContain("focus-visible:ring-2 focus-visible:ring-brand-soft");
    expect(inspector).toContain('rel="noopener noreferrer"');
  });
});
