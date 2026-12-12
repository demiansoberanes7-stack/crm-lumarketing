import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "..", "..");
const leer = (...rel: string[]) => readFileSync(path.join(RAIZ, ...rel), "utf8");

describe("ofertas y búsqueda global", () => {
  it("registra vínculo comercial, eventos y documento PDF de seguimiento", () => {
    const service = leer("src", "server", "offers", "service.ts");
    const events = leer("src", "app", "api", "ofertas", "[id]", "events", "route.ts");
    const pdf = leer("src", "app", "api", "ofertas", "[id]", "pdf", "route.ts");
    expect(service).toContain("schema.propertyOffer");
    expect(service).toContain("schema.propertyOfferEvent");
    expect(service).toContain("const amount = property.price");
    expect(events).toContain("contraoferta");
    expect(events).not.toContain('"oferta_inicial"');
    expect(pdf).toContain("Fotos de la propiedad");
    expect(pdf).toContain("Descripción de la propiedad");
    expect(pdf).toContain("getBusinessSettings");
    expect(pdf).toContain("tryLoadLogo");
    expect(pdf).toContain("branding.pdfColors.accent");
    expect(pdf).not.toContain("offer.propertyCode");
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
    expect(route).toContain("module: string");
    expect(palette).toContain("item.module");
    expect(palette).not.toContain(">Registro<");
  });

  it("ofertas y cotizaciones filtran solo con ModuleSearch", () => {
    const offers = leer("src", "components", "offers", "offers-client.tsx");
    const quotes = leer("src", "components", "quotes", "quotes-client.tsx");
    expect(offers).toContain("<ModuleSearch");
    expect(offers).toContain('placeholder="Buscar folio, cliente, propiedad, asesor, estado o monto…"');
    expect(offers).toContain("matchesAllTerms(");
    expect(offers).not.toContain("statusFilter");
    expect(offers).not.toContain('aria-label="Estado de la oferta"');
    expect(offers).not.toContain("Buscar folio, cliente, propiedad o asesor…");
    expect(quotes).toContain("<ModuleSearch");
    expect(quotes).toContain('placeholder="Buscar folio, cliente, producto, estado o monto…"');
    expect(quotes).toContain("matchesAllTerms(");
    expect(quotes).not.toContain('aria-label="Buscar cotizaciones"');
    expect(quotes).not.toContain("Buscar folio o cliente…");
  });
});
