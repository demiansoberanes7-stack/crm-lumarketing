import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const read = (...parts: string[]) => readFileSync(path.join(import.meta.dirname, "..", "..", ...parts), "utf8");

describe("web pública del asesor", () => {
  it("carga el formulario en el CRM con origen, medio y notas", () => {
    const route = read("src", "app", "api", "catalog", "public", "[org]", "[slug]", "lead", "route.ts");
    expect(route).toContain('source: "landing"');
    expect(route).toContain('medium: "sitio_web"');
    expect(route).toContain("Zona de interés:");
    expect(route).toContain("checkDistributedRateLimit");
  });

  it("publica metadatos para compartir la URL con nombre y descripción", () => {
    const page = read("src", "app", "[advisorSlug]", "page.tsx");
    expect(page).toContain("openGraph");
    expect(page).toContain("twitter");
    expect(page).toContain("metadataBase");
    expect(page).toContain("const title = data.snapshot.branding.headline");
    expect(page).toContain("const description = data.snapshot.branding.description");
  });

  it("oculta el propietario y usa favicons reales en la plantilla", () => {
    const script = read("public", "advisor-web-template", "script.js");
    const html = read("public", "advisor-web-template", "index.html");
    expect(script).not.toContain("Propiedad de");
    expect(script).not.toContain("propietario");
    expect(html).toContain("www.google.com/s2/favicons?domain=facebook.com");
    expect(html).toContain("www.google.com/s2/favicons?domain=instagram.com");
    expect(html).toContain("www.google.com/s2/favicons?domain=tiktok.com");
    expect(html).not.toContain("data-social-email");
    expect(html).not.toContain("menu-toggle watsi-menu-btn\" aria-label=\"Abrir menú");
  });
});
