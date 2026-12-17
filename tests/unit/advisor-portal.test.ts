import { describe, expect, it } from "vitest";
import { advisorPortalPath, advisorPortalSlug, advisorWhatsappUrl, normalizeWhatsappNumber, parseAdvisorPortalPath } from "@/lib/advisor-portal";

describe("advisor portal public links", () => {
  it("normalizes advisor names and preserves tenant scope in the public path", () => {
    expect(advisorPortalSlug("María José López")).toBe("maria-jose-lopez");
    const path = advisorPortalPath("org_abc123", "maria-jose-lopez");
    expect(path).toBe("/c/org_abc123--maria-jose-lopez");
    expect(parseAdvisorPortalPath("org_abc123--maria-jose-lopez")).toEqual({ organizationId: "org_abc123", slug: "maria-jose-lopez" });
    expect(parseAdvisorPortalPath("../../secret")).toBeNull();
  });

  it("normalizes WhatsApp numbers and fills product tokens", () => {
    expect(normalizeWhatsappNumber("+52 (664) 123-4567")).toBe("526641234567");
    const url = advisorWhatsappUrl("+52 664 123 4567", "Hola, me interesa {producto} ({codigo}).", "Casa en Centro", "L-123");
    expect(url).toContain("https://wa.me/526641234567?");
    expect(url).toContain(encodeURIComponent("Hola, me interesa Casa en Centro (L-123)."));
    expect(advisorWhatsappUrl("123", "Hola", "Casa", "1")).toBeNull();
  });
});
