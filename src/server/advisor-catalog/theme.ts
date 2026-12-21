import { z } from "zod";
import type { AdvisorCatalogSnapshot } from "@/lib/advisor-catalog";
import { advisorWhatsappUrl } from "@/lib/advisor-portal";

export const themeFolderSchema = z.object({
  key: z.string().trim().min(1).max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  folderRef: z.string().trim().min(1).max(255),
  manifest: z.object({
    version: z.literal(1),
    name: z.string().trim().min(1).max(80),
    entry: z.string().trim().regex(/^[A-Za-z0-9._-]+$/),
    slots: z.array(z.enum(["advisor", "branding", "properties", "whatsapp"])).min(1),
    tokens: z.record(z.string().regex(/^--[a-z0-9-]+$/), z.string().max(120)).default({}),
    assets: z.array(z.string().trim()).max(80).default([]),
  }),
  css: z.string().max(120_000).default(""),
  template: z.string().max(120_000).default(""),
});

export type ThemeFolder = z.infer<typeof themeFolderSchema>;

const SAFE_TAGS = new Set([
  "a", "article", "b", "br", "div", "em", "footer", "h1", "h2", "h3", "h4", "header",
  "i", "img", "li", "main", "p", "section", "small", "span", "strong", "style", "ul",
]);
const SAFE_ATTRS = new Set(["class", "id", "data-slot", "href", "src", "alt", "title", "aria-label"]);

export function escapeHtml(value: string | null | undefined): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** CSS de tema: solo declaraciones; sin @import, url() remota ni expresiones. */
export function sanitizeThemeCss(css: string): string {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/@import[^;]*;/gi, "")
    .replace(/@charset[^;]*;/gi, "")
    .replace(/expression\s*\([^)]*\)/gi, "")
    .replace(/url\s*\(\s*(['"]?)(?:javascript|data|vbscript):[\s\S]*?\)/gi, "")
    .replace(/-moz-binding\s*:[^;}]*/gi, "")
    .replace(/behavior\s*:[^;}]*/gi, "");
}

/**
 * Plantilla de carpeta: whitelist de etiquetas y atributos. Nunca se ejecuta
 * JavaScript del tema; los datos se inyectan como texto escapado.
 */
export function sanitizeThemeTemplate(template: string): string {
  const withoutScripts = template
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "")
    .replace(/<(iframe|object|embed|form|meta|link|base)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<(iframe|object|embed|form|meta|link|base)\b[^>]*\/?>/gi, "");

  return withoutScripts.replace(/<\/?([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/g, (match, rawTag: string, rawAttrs: string) => {
    const tag = rawTag.toLowerCase();
    if (!SAFE_TAGS.has(tag)) return "";
    if (match.startsWith("</")) return `</${tag}>`;
    const attrs = rawAttrs
      .replace(/\s(on[a-z]+)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
      .replace(/\s(?:href|src|action)\s*=\s*(["']?)(?:javascript|vbscript|data):[^"'\s>]*\1/gi, "")
      .replace(/\sstyle\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
    const kept = attrs
      .match(/([a-zA-Z-]+)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/g) ?? [];
    const safe = kept
      .map((attr) => {
        const name = attr.slice(0, attr.indexOf("=")).trim().toLowerCase();
        return SAFE_ATTRS.has(name) ? attr : "";
      })
      .filter(Boolean)
      .join(" ");
    return `<${tag}${safe ? ` ${safe}` : ""}>`;
  });
}

export function renderThemeHtml(
  snapshot: AdvisorCatalogSnapshot,
  options: { css: string; template?: string | null }
): string {
  const digits = snapshot.whatsapp.number.replace(/\D/g, "");
  const whatsappUrl = digits.length >= 10
    ? advisorWhatsappUrl(digits, "Hola, quiero conocer tu catálogo.", "", "")
    : null;
  const phone = snapshot.advisor.phone?.replace(/[^\d+]/g, "") ?? "";
  const contactUrl = whatsappUrl
    ?? (snapshot.advisor.email ? `mailto:${snapshot.advisor.email}` : phone ? `tel:${phone}` : null);
  const contactLabel = whatsappUrl ? "Contactar por WhatsApp" : snapshot.advisor.email ? "Enviar correo" : phone ? "Llamar al asesor" : "";
  const headlineWords = snapshot.branding.headline.trim().split(/\s+/u).filter(Boolean);
  const headlineBottom = headlineWords.length > 1 ? headlineWords.pop()! : "";
  const headlineTop = headlineWords.join(" ") || snapshot.branding.headline;
  const logoUrl = snapshot.branding.logoUrl;
  const advisorName = snapshot.advisor.displayName;
  const logoMarkup = logoUrl
    ? `<img class="brand-logo" src="${escapeHtml(logoUrl)}" alt="${escapeHtml(advisorName)}">`
    : `<span class="brand-name">${escapeHtml(advisorName)}</span>`;
  const footerLogoMarkup = logoUrl
    ? `<img class="footer-logo" src="${escapeHtml(logoUrl)}" alt="">`
    : "";
  const advisorVisual = snapshot.advisor.photoUrl
    ? `<img class="advisor-photo" src="${escapeHtml(snapshot.advisor.photoUrl)}" alt="${escapeHtml(advisorName)}">`
    : `<span class="advisor-initial" aria-label="${escapeHtml(advisorName)}">${escapeHtml(advisorName.trim().slice(0, 1).toUpperCase())}</span>`;
  const properties = snapshot.properties
    .map((property) => `<article class="property-card" data-property-id="${escapeHtml(property.id)}">
      ${property.imageUrl ? `<img class="property-image" src="${escapeHtml(property.imageUrl)}" alt="${escapeHtml(property.name)}" loading="lazy">` : `<div class="property-image property-image-empty">Propiedad</div>`}
      <div class="property-card-content">
        <p class="property-status">${escapeHtml(property.operation ?? property.status ?? "Disponible")}</p>
        <h3>${escapeHtml(property.name)}</h3>
        <p class="property-zone">${escapeHtml([property.zone, property.code].filter(Boolean).join(" · "))}</p>
        ${property.owner ? `<p class="property-owner">Propiedad de ${escapeHtml(property.owner)}</p>` : ""}
        <div class="property-meta"><span>${escapeHtml(property.propertyType || (property.type === "inmueble" ? "Propiedad" : "Producto"))}</span>${property.surfaceM2 !== null ? `<span>${escapeHtml(String(property.surfaceM2))} m²</span>` : ""}</div>
        <strong class="property-price">${escapeHtml((property.priceCents / 100).toLocaleString("es-MX"))} ${escapeHtml(property.currency)}</strong>
        ${contactUrl ? `<a class="button" href="${escapeHtml(contactUrl)}">Consultar</a>` : ""}
      </div>
    </article>`)
    .join("");
  const values: Record<string, string> = {
    headline: escapeHtml(snapshot.branding.headline),
    headline_top: escapeHtml(headlineTop),
    headline_bottom: escapeHtml(headlineBottom),
    subtitle: escapeHtml(snapshot.branding.subtitle),
    description: escapeHtml(snapshot.branding.description),
    advisor_name: escapeHtml(advisorName),
    advisor_role: escapeHtml(snapshot.advisor.roleTitle || "Asesor inmobiliario"),
    logo_markup: logoMarkup,
    footer_logo_markup: footerLogoMarkup,
    advisor_visual: advisorVisual,
    properties_count: escapeHtml(String(snapshot.properties.length)),
    properties,
    whatsapp_url: escapeHtml(whatsappUrl),
    contact_url: escapeHtml(contactUrl),
    contact_label: escapeHtml(contactLabel),
  };

  const tokens = snapshot.branding.theme?.tokens ?? {};
  const cssVars = Object.entries(tokens)
    .filter(([key]) => /^--[a-z0-9-]+$/.test(key))
    .map(([key, value]) => `${key}:${value.replace(/[;{}]/g, "")};`)
    .join("");
  const style = `<style>:root{${cssVars}}${sanitizeThemeCss(options.css)}</style>`;
  let template = options.template?.trim()
    ? sanitizeThemeTemplate(options.template)
    : "<main data-slot=\"branding\"><h1>{{headline}}</h1><p>{{subtitle}}</p><p>{{description}}</p></main><section data-slot=\"advisor\">{{advisor_name}}</section><section data-slot=\"properties\">{{properties}}</section>";
  if (!contactUrl) {
    template = template.replace(/\s*<a\b[^>]*href=["']\{\{(?:contact_url|whatsapp_url)\}\}["'][^>]*>[\s\S]*?<\/a>/gi, "");
  }
  const body = template.replace(/\{\{([a-z_]+)\}\}/g, (match, key: string) => values[key] ?? "");
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${values.headline}</title>${style}</head><body>${body}</body></html>`;
}

/** Comprueba que la carpeta no intente entregar código ejecutable. */
export function assertSafeThemeFolder(folder: ThemeFolder): void {
  const executable = /<script\b|on[a-z]+\s*=|javascript:|vbscript:|data:text\/html|eval\s*\(|document\.write/i;
  if (executable.test(folder.template) || executable.test(folder.css)) {
    throw new Error("La carpeta de tema contiene código ejecutable; solo se permite HTML estático y CSS.");
  }
  if (!folder.manifest.slots.length) throw new Error("El manifest debe declarar al menos un slot.");
}
