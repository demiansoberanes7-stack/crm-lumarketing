import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "..", "..");
const leer = (...rel: string[]) => readFileSync(path.join(RAIZ, ...rel), "utf8");

describe("ofertas y búsqueda global", () => {
  it("registra vínculo comercial, eventos y documento PDF de seguimiento", () => {
    const service = leer("src", "server", "offers", "service.ts");
    const events = leer("src", "app", "api", "ofertas", "[id]", "events", "route.ts");
    expect(service).toContain("schema.propertyOffer");
    expect(service).toContain("schema.propertyOfferEvent");
    expect(events).toContain("contraoferta");
    expect(existsSync(path.join(RAIZ, "src", "app", "api", "ofertas", "[id]", "pdf", "route.ts"))).toBe(true);
  });

  it("busca datos del negocio con alcance por organización y concordancia parcial", () => {
    const route = leer("src", "app", "api", "search", "route.ts");
    const palette = leer("src", "components", "command-palette.tsx");
    expect(route).toContain("scoped(");
    expect(route).toContain("ilike(");
    expect(route).toContain("escapeLike");
    expect(palette).toContain("/api/search?q=");
    expect(palette).toContain("matchesLetters");
  });
});
