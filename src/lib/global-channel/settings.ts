import { z } from "zod";

/** Dirección del sitio sin parámetros, `index.html` ni barra final. Conserva la ruta. */
export function siteAddress(value: string): string {
  const url = new URL(value);
  return url.origin + url.pathname.replace(/\/(?:index\.html)?$/i, "");
}

/** Lo que el navegador manda en `Origin`: sin la ruta. */
export function siteOrigin(value: string): string | null {
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

/**
 * Mismo sitio con y sin «www.»: el navegador manda uno u otro según cómo esté
 * puesto el dominio, y quien lo escribe en Ajustes no tiene por qué saberlo.
 */
export function sameSite(a: string, b: string): boolean {
  const key = (value: string) => siteOrigin(value)?.replace(/^(https?:\/\/)www\./, "$1") ?? null;
  return key(a) !== null && key(a) === key(b);
}

/** Lo que se escribe en Ajustes. «mi-sitio.com» se entiende como https. */
export const siteUrlSchema = z.preprocess(
  (value) => withHttps(value),
  z.url({ protocol: /^https?$/, error: "Escribe la dirección completa, con https://" }).max(1024)
).transform(siteAddress);

/** «instagram.com/negocio» se entiende como https; un esquema escrito se respeta y se valida. */
function withHttps(value: unknown): unknown {
  const text = typeof value === "string" ? value.trim() : value;
  return typeof text === "string" && /^[\w-]+(\.[\w-]+)+(\/|\?|$)/.test(text) ? `https://${text}` : text;
}
const httpsUrl = (message: string) => z.preprocess(withHttps, z.url({ protocol: /^https$/, error: message }).max(1024));
const optionalUrl = (message: string) => z.union([z.literal(""), httpsUrl(message)]).default("");

/** Número o enlace de WhatsApp; siempre sale como enlace. Diez dígitos es un número mexicano. */
const whatsapp = z.string().trim().max(1024).transform((value, ctx) => {
  const typed = value.replace(/\D/g, "");
  const digits = typed.length === 10 && !value.startsWith("+") ? `52${typed}` : typed;
  if (/^\+?[\d\s().-]+$/.test(value) && digits.length >= 11 && digits.length <= 15) return `https://wa.me/${digits}`;
  const url = URL.canParse(value) ? new URL(value) : null;
  if (url?.protocol === "https:" && ["wa.link", "wa.me", "api.whatsapp.com"].includes(url.hostname)) return url.href;
  ctx.addIssue({
    code: "custom",
    message: "Escribe el WhatsApp a diez dígitos, con código de país si no es de México, o un enlace de WhatsApp.",
  });
  return z.NEVER;
});

const text = (max: number) => z.string().trim().max(max);

/** Un dato vacío no se guarda: el sitio sigue mostrando el suyo. */
const optional = <T>(field: z.ZodType<T, unknown>) =>
  z.preprocess((value) => (typeof value === "string" && !value.trim() ? undefined : value), field.optional());

/** Cada sección se guarda por separado. Todo es público: aquí no va nada privado. */
export const siteSettingsSchema = z.object({
  contacto: z.object({
    telefono: optional(text(40).refine((value) => /^\+?[\d\s().-]+$/.test(value) && value.replace(/\D/g, "").length >= 10,
      "Escribe un teléfono de al menos 10 dígitos.")),
    correo: optional(z.email("Escribe un correo electrónico válido.").max(255)),
    whatsapp: optional(whatsapp),
    privacidad: optional(httpsUrl("Escribe la dirección completa del aviso de privacidad, con https://")),
  }).optional(),
  redes: z.array(z.object({
    nombre: text(60).min(1, "Cada red necesita un nombre."),
    url: optionalUrl("Escribe la dirección completa de cada red, con https://"),
  })).max(20).optional(),
  servicios: z.array(z.object({
    // Ruta dentro del sitio (`assets/…`) o imagen por https.
    foto: z.union([z.string().trim().regex(/^assets\/[\w./-]+$/).max(255), optionalUrl("La foto debe ser una dirección con https:// o una ruta assets/…")]),
    titulo: text(120).min(1, "Cada servicio necesita un título."),
    descripcion: text(500).default(""),
    costo: text(80).default(""),
    cta: text(60).default(""),
    whatsapp: z.union([z.literal(""), whatsapp]).default(""),
  })).max(30).optional(),
}).strict();

export type SiteSettings = z.output<typeof siteSettingsSchema>;

/** Dígitos de un enlace directo (`wa.me/52…`); `null` si es corto y no dice el número. */
export function whatsappNumber(link: string | undefined): string | null {
  const url = link && URL.canParse(link) ? new URL(link) : null;
  const digits = url?.hostname === "wa.me" ? url.pathname.slice(1)
    : url?.hostname === "api.whatsapp.com" ? (url.searchParams.get("phone") ?? "").replace(/\D/g, "")
      : "";
  return /^\d{11,15}$/.test(digits) ? digits : null;
}
