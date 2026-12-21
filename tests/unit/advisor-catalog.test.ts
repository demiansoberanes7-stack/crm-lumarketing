import { describe, expect, it } from "vitest";
import {
  catalogEtag,
  matchesTargetPath,
  normalizeTargetPageUrl,
  selectAdvisorProducts,
  themeManifestSchema,
  type SelectionCandidate,
} from "@/lib/advisor-catalog";
import {
  assertSafeThemeFolder,
  escapeHtml,
  renderThemeHtml,
  sanitizeThemeCss,
  sanitizeThemeTemplate,
  themeFolderSchema,
} from "@/server/advisor-catalog/theme";
import {
  ADVISOR_LANDING_THEME_CSS,
  ADVISOR_LANDING_THEME_KEY,
  ADVISOR_LANDING_THEME_TEMPLATE,
} from "@/lib/advisor-catalog/default-theme";

const product = (id: string, extra: Partial<SelectionCandidate> = {}): SelectionCandidate => ({
  id,
  tipo: "inmueble",
  estado: "disponible",
  caracteristicas: { "Código": `LMK-${id}`, Zona: "Centro" },
  available: true,
  ...extra,
});

const baseOptions = {
  selectionMode: "all" as const,
  includedPropertyIds: [] as string[],
  excludedPropertyIds: [] as string[],
  featuredPropertyIds: [] as string[],
  manualOrder: [] as string[],
  showProperties: true,
  showProducts: false,
};

describe("selección persistente de inventario del asesor", () => {
  it("publica todas las fichas disponibles asignadas y excluye estados archivados", () => {
    const rows = [
      product("a"),
      product("b", { estado: "vendido" }),
      product("c", { available: false }),
      product("d", { tipo: "producto" }),
    ];
    expect(selectAdvisorProducts(rows, baseOptions).map((row) => row.id)).toEqual(["a"]);
  });

  it("respeta modo seleccionados, excluidos, destacados y orden manual sin consultas extra", () => {
    const rows = [product("a"), product("b"), product("c"), product("d")];
    const result = selectAdvisorProducts(rows, {
      ...baseOptions,
      selectionMode: "selected",
      includedPropertyIds: ["a", "b", "c"],
      excludedPropertyIds: ["b"],
      featuredPropertyIds: ["c"],
      manualOrder: ["c", "a"],
    });
    expect(result.map((row) => row.id)).toEqual(["c", "a"]);
  });

  it("un subconjunto vacío en modo seleccionados no publica nada", () => {
    expect(selectAdvisorProducts([product("a")], { ...baseOptions, selectionMode: "selected" })).toEqual([]);
  });

  it("el ETag cambia al versionar configuración, tema o inventario", () => {
    const at = new Date("2026-01-01T00:00:00.000Z");
    const original = catalogEtag({ configVersion: 1, configUpdatedAt: at, themeVersion: null, maxProductUpdatedAt: at });
    expect(catalogEtag({ configVersion: 2, configUpdatedAt: at, themeVersion: null, maxProductUpdatedAt: at })).not.toBe(original);
    expect(catalogEtag({ configVersion: 1, configUpdatedAt: at, themeVersion: 3, maxProductUpdatedAt: at })).not.toBe(original);
    expect(catalogEtag({ configVersion: 1, configUpdatedAt: at, themeVersion: null, maxProductUpdatedAt: new Date("2026-02-01T00:00:00.000Z") })).not.toBe(original);
  });
});

describe("URL destino y origen del embed", () => {
  it("conserva la subruta del proyecto de GitHub Pages", () => {
    const url = normalizeTargetPageUrl("https://demiansoberanes7-stack.github.io/portafolio-propiedades/propiedades.html");
    expect(url).toBe("https://demiansoberanes7-stack.github.io/portafolio-propiedades/propiedades.html");
    expect(new URL(url).origin).toBe("https://demiansoberanes7-stack.github.io");
  });

  it("normaliza barra final y rechaza esquemas y rutas relativas peligrosas", () => {
    expect(normalizeTargetPageUrl("https://ejemplo.mx/portafolio/")).toBe("https://ejemplo.mx/portafolio/");
    expect(() => normalizeTargetPageUrl("javascript:alert(1)")).toThrow();
    expect(() => normalizeTargetPageUrl("https://user:pass@ejemplo.mx/")).toThrow();
    expect(() => normalizeTargetPageUrl("https://ejemplo.mx/../secreto")).toThrow();
  });

  it("pathname_strict exige que el referer esté bajo la página guardada", () => {
    const target = "https://demiansoberanes7-stack.github.io/portafolio-propiedades/propiedades.html";
    expect(matchesTargetPath("https://demiansoberanes7-stack.github.io/portafolio-propiedades/propiedades.html?x=1", target)).toBe(true);
    expect(matchesTargetPath("https://demiansoberanes7-stack.github.io/otro.html", target)).toBe(false);
    expect(matchesTargetPath(null, null)).toBe(true);
  });
});

describe("adaptador seguro de carpetas de diseño", () => {
  const folder = {
    key: "mi-tema",
    folderRef: "web CRM",
    manifest: {
      version: 1 as const,
      name: "Mi tema",
      entry: "index.html",
      slots: ["branding", "properties" as const],
      tokens: { "--brand": "#fff" },
      assets: ["assets/logo.png"],
    },
    css: "@import url(https://evil.test/x.css); body{color:red}",
    template: '<h1>{{headline}}</h1><script>alert(1)</script><a href="javascript:alert(1)" onclick="x()">x</a>{{properties}}',
  };

  it("el manifest rechaza versiones desconocidas y slots vacíos", () => {
    expect(themeManifestSchema.safeParse({ ...folder.manifest, version: 2 }).success).toBe(false);
    expect(themeManifestSchema.safeParse({ ...folder.manifest, slots: [] }).success).toBe(false);
    expect(themeManifestSchema.safeParse(folder.manifest).success).toBe(true);
  });

  it("la ingesta rechaza código ejecutable en la carpeta", () => {
    expect(() => assertSafeThemeFolder(themeFolderSchema.parse(folder))).toThrow(/ejecutable/);
  });

  it("sanitiza CSS y plantilla y escapa datos antes de renderizar", () => {
    const css = sanitizeThemeCss(folder.css);
    expect(css).not.toContain("@import");
    expect(css).toContain("color:red");
    const template = sanitizeThemeTemplate(folder.template);
    expect(template).not.toContain("<script");
    expect(template).not.toContain("javascript:");
    expect(template).not.toContain("onclick");
    expect(escapeHtml('<img src=x onerror="alert(1)">')).toContain("&lt;img");
  });

  it("renderiza una landing con datos escapados y sin scripts", () => {
    const html = renderThemeHtml({
      schemaVersion: 1,
      etag: "W/\"x\"",
      generatedAt: "2026-01-01T00:00:00.000Z",
      advisor: {
        id: "u1",
        name: "Efraín <b>Hipólito</b>",
        displayName: "Efraín <b>Hipólito</b>",
        roleTitle: null,
        email: null,
        phone: null,
        bio: null,
        visitAddress: null,
        socialLinks: { facebook: null, instagram: null, tiktok: null },
        slug: "efrain",
        photoUrl: "/api/media/public/org_1/advisor/photo-1.jpg",
      },
      branding: { headline: "ELEVA TU PATRIMONIO", subtitle: "", description: "", logoUrl: "/api/media/public/org_1/logo-1.png", theme: { key: "mi-tema", version: 1, tokens: {} } },
      whatsapp: { number: "526641234567", messageTemplate: "Hola {producto}" },
      visibility: "public",
      filters: { mode: "all", sort: "recent", featuredOnly: false },
      properties: [{
        id: "p1", code: "LMK-1", name: "Casa segura", type: "inmueble", propertyType: "Casa", status: "disponible",
        zone: "Centro", operation: "Venta", surfaceM2: 120, featured: false,
        shortDescription: null, description: "Casa de prueba", characteristics: { Recámaras: "3" }, priceCents: 1_700_000_00, currency: "MXN", imageUrl: "/casa.jpg",
      }],
      meta: { total: 0, returned: 0, truncated: false },
    }, { css: "body{color:red}", template: "<main>{{logo_markup}}<h1>{{headline}}</h1><p>{{advisor_name}}</p>{{advisor_visual}}{{properties}}</main>" });
    expect(html).toContain("ELEVA TU PATRIMONIO");
    expect(html).not.toContain("<b>");
    expect(html).not.toContain("<script");
    expect(html).toContain("property-card");
    expect(html).toContain("logo-1.png");
    expect(html).toContain("photo-1.jpg");
  });

  it("el tema editorial incorporado usa el layout de la referencia sin scripts ni assets ajenos", () => {
    expect(ADVISOR_LANDING_THEME_KEY).toBe("asesor-editorial");
    expect(ADVISOR_LANDING_THEME_TEMPLATE).toContain("{{advisor_visual}}");
    expect(ADVISOR_LANDING_THEME_TEMPLATE).toContain("{{properties}}");
    expect(ADVISOR_LANDING_THEME_CSS).toContain(".property-grid");
    expect(ADVISOR_LANDING_THEME_TEMPLATE).not.toContain("<script");
    expect(ADVISOR_LANDING_THEME_TEMPLATE).not.toContain("<form");
    expect(ADVISOR_LANDING_THEME_TEMPLATE).not.toContain("<iframe");
  });

  it("permite publicar sin WhatsApp y usa correo/teléfono como contacto alternativo", () => {
    const html = renderThemeHtml({
      schemaVersion: 1,
      etag: "W/\"contact\"",
      generatedAt: "2026-01-01T00:00:00.000Z",
      advisor: {
        id: "u1",
        name: "Asesor",
        displayName: "Asesor",
        roleTitle: null,
        email: "asesor@ejemplo.mx",
        phone: null,
        bio: null,
        visitAddress: null,
        socialLinks: { facebook: null, instagram: null, tiktok: null },
        slug: "asesor",
        photoUrl: null,
      },
      branding: { headline: "Catálogo", subtitle: "", description: "", logoUrl: null, theme: null },
      whatsapp: { number: "", messageTemplate: "Hola {producto}" },
      visibility: "public",
      filters: { mode: "all", sort: "recent", featuredOnly: false },
      properties: [],
      meta: { total: 0, returned: 0, truncated: false },
    }, { css: "", template: "<main><a href=\"{{contact_url}}\">{{contact_label}}</a></main>" });

    expect(html).toContain('href="mailto:asesor@ejemplo.mx"');
    expect(html).toContain("Enviar correo");
    expect(html).not.toContain("Contactar por WhatsApp");
  });
});
