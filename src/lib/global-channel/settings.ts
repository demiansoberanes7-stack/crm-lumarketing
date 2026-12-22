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

const httpsUrl = (message: string) => z.url({ protocol: /^https$/, error: message }).max(1024);
const optionalUrl = (message: string) => z.union([z.literal(""), httpsUrl(message)]).default("");

/** Número con código de país o enlace de WhatsApp; siempre sale como enlace. */
const whatsapp = z.string().trim().max(1024).transform((value, ctx) => {
  const digits = value.replace(/\D/g, "");
  if (/^\+?[\d\s().-]+$/.test(value) && digits.length >= 11 && digits.length <= 15) return `https://wa.me/${digits}`;
  const url = URL.canParse(value) ? new URL(value) : null;
  if (url?.protocol === "https:" && ["wa.link", "wa.me", "api.whatsapp.com"].includes(url.hostname)) return url.href;
  ctx.addIssue({
    code: "custom",
    message: "Escribe el WhatsApp con código de país (por ejemplo, 52 y diez dígitos) o un enlace de WhatsApp.",
  });
  return z.NEVER;
});

const text = (max: number) => z.string().trim().max(max);

/** Cada sección se guarda por separado. Todo es público: aquí no va nada privado. */
export const siteSettingsSchema = z.object({
  contacto: z.object({
    telefono: text(40).refine((value) => /^\+?[\d\s().-]+$/.test(value) && value.replace(/\D/g, "").length >= 10,
      "Escribe un teléfono de al menos 10 dígitos."),
    correo: z.email("Escribe un correo electrónico válido.").max(255),
    whatsapp,
    privacidad: httpsUrl("Escribe la dirección completa del aviso de privacidad, con https://"),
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
