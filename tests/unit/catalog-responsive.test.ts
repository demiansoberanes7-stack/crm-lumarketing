import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const read = (...parts: string[]) => readFileSync(path.join(ROOT, ...parts), "utf8");

describe("responsividad del editor y detalle de propiedades", () => {
  it("guía por pasos desde el encabezado, sin una fila de pestañas que quite espacio", () => {
    const client = read("src", "components", "catalog", "catalog-client.tsx");
    expect(client).not.toContain("form-dialog-tabs");
    expect(client).toContain("Paso {FORM_STEPS.findIndex");
  });

  it("da al enlace de Google Maps un foco visible coherente y contenido", () => {
    const inspector = read("src", "components", "catalog", "inventory-inspector.tsx");
    expect(inspector).toContain("focus-visible:outline-none");
    expect(inspector).toContain("focus-visible:ring-2 focus-visible:ring-brand-soft");
    expect(inspector).toContain('rel="noopener noreferrer"');
  });
});
