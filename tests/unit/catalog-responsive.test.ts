import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const read = (...parts: string[]) => readFileSync(path.join(ROOT, ...parts), "utf8");

describe("responsividad del editor y detalle de propiedades", () => {
  it("ajusta el stepper a cuatro columnas amplias y dos en móvil, sin etiquetas rígidas", () => {
    const css = read("src", "app", "globals.css");
    const client = read("src", "components", "catalog", "catalog-client.tsx");

    expect(css).toContain("grid-template-columns: repeat(4, minmax(0, 1fr))");
    expect(css).toContain("grid-template-columns: repeat(2, minmax(0, 1fr))");
    expect(css).toContain("overflow: hidden");
    expect(client).toContain('text-left text-sm leading-tight');
    expect(client).not.toContain("whitespace-nowrap text-sm");
  });

  it("da al enlace de Google Maps un foco visible coherente y contenido", () => {
    const inspector = read("src", "components", "catalog", "inventory-inspector.tsx");
    expect(inspector).toContain("focus-visible:outline-none");
    expect(inspector).toContain("focus-visible:ring-2 focus-visible:ring-brand-soft");
    expect(inspector).toContain('rel="noopener noreferrer"');
  });
});
