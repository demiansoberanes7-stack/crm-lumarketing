export type AdvisorPortalInput = {
  userId: string;
  slug: string;
  enabled: boolean;
  headline: string;
  subtitle: string;
  description: string;
  photoPath: string | null;
  logoPath: string | null;
  websiteOrigin: string;
  whatsappNumber: string;
  whatsappMessage: string;
  displayName: string | null;
  roleTitle: string | null;
  publicEmail: string | null;
  phone: string | null;
  bio: string | null;
  visitAddress: string | null;
  socialLinks: { facebook: string | null; instagram: string | null; tiktok: string | null };
  showProperties: boolean;
  showProducts: boolean;
};

export function advisorPortalSlug(name: string): string {
  return name.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
    .slice(0, 60) || "asesor";
}

export function advisorPortalPath(organizationId: string, slug: string): string {
  return `/c/${organizationId}--${slug}`;
}

export function advisorLandingPath(organizationSlug: string, advisorSlug: string): string {
  return `/l/${encodeURIComponent(organizationSlug)}/${encodeURIComponent(advisorSlug)}`;
}

export function advisorCatalogPublicOrigin(currentOrigin: string): string {
  try {
    const url = new URL(currentOrigin);
    if (url.hostname.toLowerCase() === "crm.lumarketing.digital") {
      url.hostname = "catalogos.crm.lumarketing.digital";
    }
    return url.origin;
  } catch {
    return currentOrigin;
  }
}

export function parseAdvisorPortalPath(value: string): { organizationId: string; slug: string } | null {
  const separator = value.indexOf("--");
  if (separator < 1) return null;
  const organizationId = value.slice(0, separator);
  const slug = value.slice(separator + 2);
  if (!/^[A-Za-z0-9][\w-]{0,63}$/.test(organizationId) || !/^[a-z0-9][a-z0-9-]{0,79}$/i.test(slug)) return null;
  return { organizationId, slug: slug.toLowerCase() };
}

export function normalizeWhatsappNumber(value: string): string {
  return value.replace(/\D/g, "").slice(0, 15);
}

export function normalizeWebsiteOrigin(value: string): string {
  const trimmed = value.trim();
  const url = new URL(trimmed.includes("://") ? trimmed : `https://${trimmed}`);
  const localHttp = url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
  if ((url.protocol !== "https:" && !localHttp) || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("Captura solo el dominio o subdominio HTTPS de la web, sin ruta ni credenciales.");
  }
  return url.origin;
}

export function advisorWhatsappUrl(number: string, message: string, productName: string, code: string): string | null {
  const digits = normalizeWhatsappNumber(number);
  if (digits.length < 10) return null;
  const text = message.replaceAll("{producto}", productName).replaceAll("{codigo}", code);
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}
