import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "..", "..");
const leer = (...rel: string[]) => readFileSync(path.join(RAIZ, ...rel), "utf8");

describe("búsqueda global", () => {
  it("busca datos del negocio con alcance por organización y concordancia parcial", () => {
    const route = leer("src", "app", "api", "search", "route.ts");
    const palette = leer("src", "components", "command-palette.tsx");
    expect(route).toContain("scoped(");
    expect(route).toContain("ilike(");
    expect(route).toContain("escapeLike");
    expect(palette).toContain("/api/search?q=");
    expect(palette).toContain("matchesLetters");
    expect(route).toContain("module: string");
    expect(palette).toContain("item.module");
    expect(palette).not.toContain(">Registro<");
  });

  it("cotizaciones filtra solo con ModuleSearch", () => {
    const quotes = leer("src", "components", "quotes", "quotes-client.tsx");
    expect(quotes).toContain("<ModuleSearch");
    expect(quotes).toContain('placeholder="Buscar folio, cliente, producto, estado o monto…"');
    expect(quotes).toContain("matchesAllTerms(");
    expect(quotes).not.toContain('aria-label="Buscar cotizaciones"');
    expect(quotes).not.toContain("Buscar folio o cliente…");
  });
});
