import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { advisorCatalogPublicOrigin, advisorLandingPath, advisorPortalPath, advisorPortalSlug, advisorWhatsappUrl, normalizeWebsiteOrigin, normalizeWhatsappNumber, parseAdvisorPortalPath } from "@/lib/advisor-portal";
import { createWebLinkCode, originFromReferer, verifyWebLinkCode, webLinkCodeHash } from "@/server/advisor-portal/web-link";

describe("advisor portal public links", () => {
  it("normalizes advisor names and publishes concise advisor-only paths", () => {
    expect(advisorPortalSlug("María José López")).toBe("maria-jose-lopez");
    expect(advisorLandingPath("maria-jose-lopez")).toBe("/maria-jose-lopez");
    const path = advisorPortalPath("org_abc123", "maria-jose-lopez");
    expect(path).toBe("/c/org_abc123--maria-jose-lopez");
    expect(parseAdvisorPortalPath("org_abc123--maria-jose-lopez")).toEqual({ organizationId: "org_abc123", slug: "maria-jose-lopez" });
    expect(parseAdvisorPortalPath("org_abc123--axel-soberanes-4ugEtZ")).toEqual({ organizationId: "org_abc123", slug: "axel-soberanes-4ugetz" });
    expect(advisorCatalogPublicOrigin("https://crm.lumarketing.digital")).toBe("https://crm.lumarketing.digital");
    expect(advisorCatalogPublicOrigin("http://localhost:3100")).toBe("http://localhost:3100");
    expect(parseAdvisorPortalPath("../../secret")).toBeNull();
  });

  it("normalizes WhatsApp numbers and fills product tokens", () => {
    expect(normalizeWhatsappNumber("+52 (664) 123-4567")).toBe("526641234567");
    const url = advisorWhatsappUrl("+52 664 123 4567", "Hola, me interesa {producto} ({codigo}).", "Casa en Centro", "L-123");
    expect(url).toContain("https://wa.me/526641234567?");
    expect(url).toContain(encodeURIComponent("Hola, me interesa Casa en Centro (L-123)."));
    expect(advisorWhatsappUrl("123", "Hola", "Casa", "1")).toBeNull();
  });

  it("restricts web linking to one HTTPS origin or local development", () => {
    expect(normalizeWebsiteOrigin("https://asesor.ejemplo.com/")).toBe("https://asesor.ejemplo.com");
    expect(normalizeWebsiteOrigin("http://localhost:3100")).toBe("http://localhost:3100");
    expect(() => normalizeWebsiteOrigin("https://asesor.ejemplo.com/catalogo")).toThrow();
    expect(() => normalizeWebsiteOrigin("http://asesor.ejemplo.com")).toThrow();
    expect(originFromReferer("https://asesor.ejemplo.com/path/page")).toBe("https://asesor.ejemplo.com");
    expect(originFromReferer(null)).toBeNull();
  });

  it("stores only a hash for the single-use web embed code", () => {
    const code = createWebLinkCode();
    const hash = webLinkCodeHash(code);
    expect(code.startsWith("wlc_")).toBe(true);
    expect(hash).not.toContain(code);
    expect(verifyWebLinkCode(code, hash)).toBe(true);
    expect(verifyWebLinkCode("wlc_wrong", hash)).toBe(false);
    expect(verifyWebLinkCode(code, null)).toBe(false);
  });

  it("returns both the copyable embed URL and iframe snippet", () => {
    const route = readFileSync(new URL("../../src/app/api/settings/advisor-portals/web-link/route.ts", import.meta.url), "utf8");
    expect(route).toContain("embedUrl: src, snippet");
    expect(route).toContain('referrerpolicy="origin"');
  });

  it("keeps Web and WordPress as direct settings destinations instead of a nested mode menu", () => {
    const webSettings = readFileSync(new URL("../../src/components/settings/advisor-portals-client.tsx", import.meta.url), "utf8");
    const wordpressSettings = readFileSync(new URL("../../src/components/settings/integrations-client.tsx", import.meta.url), "utf8");
    expect(webSettings).not.toContain("IntegrationModeSelector");
    expect(wordpressSettings).not.toContain("IntegrationModeSelector");
  });

  it("connects publication to the reference template with automatic inventory", () => {
    const webSettings = readFileSync(new URL("../../src/components/settings/advisor-portals-client.tsx", import.meta.url), "utf8");
    const landing = readFileSync(new URL("../../src/app/l/[slug]/page.tsx", import.meta.url), "utf8");
    const publicLanding = readFileSync(new URL("../../src/app/l/[slug]/[advisorSlug]/page.tsx", import.meta.url), "utf8");
    const shortLanding = readFileSync(new URL("../../src/app/[advisorSlug]/page.tsx", import.meta.url), "utf8");
    const frame = readFileSync(new URL("../../src/components/advisor-landing-frame.tsx", import.meta.url), "utf8");
    const template = readFileSync(new URL("../../public/advisor-web-template/script.js", import.meta.url), "utf8");
    const templateHtml = readFileSync(new URL("../../public/advisor-web-template/index.html", import.meta.url), "utf8");
    const templateCss = readFileSync(new URL("../../public/advisor-web-template/styles.css", import.meta.url), "utf8");
    expect(webSettings).toContain('onClick={() => void publishWebsite()}');
    expect(webSettings).toContain("crm-web-reference");
    expect(webSettings).toContain("Publicar mi web");
    expect(frame).toContain("/advisor-web-template/index.html?catalog=");
    expect(template).toContain("catalogUrl");
    expect(template).toContain("snapshot.properties");
    expect(template).toContain("const advisorPhoto = snapshot.advisor?.photoUrl");
    expect(template).toContain("setImage(hero, advisorPhoto, heroFallback)");
    expect(templateHtml).not.toContain("wa.link");
    expect(template).not.toContain("watsi-tab");
    expect(templateHtml).not.toContain("Propiedades</button>");
    expect(templateHtml).not.toContain("data-social-email");
    expect(templateHtml).not.toContain("api.faviconkit.com");
    expect(templateHtml).toContain("https://www.google.com/s2/favicons?domain=facebook.com&sz=64");
    expect(templateHtml).toContain("https://www.google.com/s2/favicons?domain=instagram.com&sz=64");
    expect(templateHtml).toContain("https://www.google.com/s2/favicons?domain=tiktok.com&sz=64");
    expect(templateCss).toContain("border-radius: 0 !important");
    expect(templateCss).toContain("background: transparent !important");
    expect(template).not.toContain("Propiedad de");
    expect(webSettings).toContain("advisorLandingPath(selected.assignment?.publishedUrlSlug || config.advisorSlug)");
    expect(publicLanding).toContain("resolveAdvisorLandingByOrganizationSlug");
    expect(landing).toContain("permanentRedirect(advisorLandingPath");
    expect(shortLanding).toContain("resolveAdvisorLandingByPublishedSlug");
    expect(shortLanding).toContain("const title = data.snapshot.branding.headline");
    expect(shortLanding).toContain("const description = data.snapshot.branding.description");
    expect(publicLanding).toContain("permanentRedirect(advisorLandingPath");
    expect(landing).toContain("openGraph:");
    const listTemplate = readFileSync(new URL("../../public/advisor-web-template/properties.js", import.meta.url), "utf8");
    expect(listTemplate).not.toContain("Propiedad de");
    const resolver = readFileSync(new URL("../../src/server/advisor-catalog/resolve.ts", import.meta.url), "utf8");
    expect(resolver).toContain("propietario|owner|dueño|dueno");
  });

  it("liga la subida y vista previa de fotos al asesor seleccionado", () => {
    const upload = readFileSync(new URL("../../src/app/api/settings/advisor-portals/media/route.ts", import.meta.url), "utf8");
    const storage = readFileSync(new URL("../../src/server/advisor-portal/photo.ts", import.meta.url), "utf8");
    const configs = readFileSync(new URL("../../src/app/api/settings/advisor-catalog/configs/route.ts", import.meta.url), "utf8");
    const editor = readFileSync(new URL("../../src/components/settings/advisor-portals-client.tsx", import.meta.url), "utf8");
    expect(upload).toContain('const userId = form.get("userId")');
    expect(upload).toContain("validateProjectMember(session.organizationId, userId)");
    expect(upload).toContain("saveAdvisorImage(session.organizationId, userId, kind");
    expect(storage).toContain('`advisor/${ownerKey}/${filename}`');
    expect(storage).toContain("url: `/api/media/public/${organizationId}/${path}`");
    expect(configs).toContain("photoUrl: portal.photoPath ?");
    expect(editor).toContain('formData.set("userId", targetUserId)');
    expect(editor).toContain("photoPath: data.path!, photoUrl: data.url ?? null");
    expect(editor).toContain("alt={`Fotografía de ${portal.displayName || selected.name}`}");
    expect(editor).toContain("Quitar foto de esta web");
  });
});
