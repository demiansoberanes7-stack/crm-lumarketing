import { combineBathrooms } from "@/lib/catalog/bathrooms";
import { financingLabel } from "@/lib/catalog/financing";
import { whatsappLink } from "@/lib/whatsapp-link";
import { z } from "zod";
import type { FlyerLogo } from "./pen";
import type { FichaDesign } from "@/lib/business-settings";
import type { ProductImageDto } from "@/lib/catalog/dto";

/**
 * Volante de una propiedad.
 *
 * Lo que se imprime se resuelve en capas, de menor a mayor prioridad:
 * estilo base del negocio → plantilla → datos vivos de la propiedad y del
 * asesor → lo que la persona escribió a mano. Solo se guarda la última capa:
 * si cambia el precio en el inventario, el volante guardado también cambia,
 * salvo que ese precio se haya escrito a mano.
 */

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Color inválido");
const text = (max: number) => z.string().max(max, `Máximo ${max} caracteres`);

/** Topes por campo: lo que cabe en el volante de un cuarto de hoja carta. */
export const FLYER_LIMITS = {
  brand: 24, tag: 50, status: 24, pl: 20, qrt: 16, qrl: 500,
  title: 80, loc: 80, price: 24, cur: 6, fin: 60,
  ter: 12, con: 12, rec: 6, ban: 6, aut: 6, niv: 6,
  feat: 300, info: 360, adv: 50, tel: 24, email: 80,
} as const;
export const FLYER_TEMPLATE_NAME_MAX = 60;
export const FLYER_MAX_PHOTOS = 3;
export const FLYER_MAX_FEATURES = 8;
export const FLYERS_PER_SHEET = 4;

export const QR_MODES = ["whatsapp", "portal", "link"] as const;

const link = text(FLYER_LIMITS.qrl).refine((value) => {
  if (!value.trim()) return true;
  try { return ["http:", "https:"].includes(new URL(value.trim()).protocol); } catch { return false; }
}, "El enlace del QR debe empezar con https://");

/** Acomodos del volante. Los volantes y plantillas guardados sin este dato usan el clásico. */
export const FLYER_LAYOUTS = [
  { id: "clasico", name: "Clásico", hint: "Marca arriba, foto horizontal y datos en recuadros." },
  { id: "portada", name: "Portada", hint: "Foto grande con el título encima y contacto en una franja." },
  { id: "lateral", name: "Lateral", hint: "Columna de color con marca, datos y QR grande." },
] as const;
export type FlyerLayoutId = (typeof FLYER_LAYOUTS)[number]["id"];
export const flyerLayoutSchema = z.enum(FLYER_LAYOUTS.map((item) => item.id) as [FlyerLayoutId, ...FlyerLayoutId[]]);

/**
 * Logo del volante: el de la empresa (`auto`), ninguno, o uno subido aparte.
 * Los volantes guardados sin este dato usan el de la empresa.
 */
export const flyerLogoSchema = z.union([z.literal("auto"), z.literal("none"), z.object({
  id: z.string().regex(/^flg_[\w-]{1,60}$/, "Logo inválido"), ratio: z.number().min(0.05).max(20), light: z.boolean().optional(),
}).strict()]);
export type FlyerLogoChoice = z.infer<typeof flyerLogoSchema>;
export const BUSINESS_LOGO_ID = "empresa";

export function resolveLogo(choice: FlyerLogoChoice, business: FlyerLogo | null): FlyerLogo | null {
  return choice === "auto" ? business : choice === "none" ? null : choice;
}

/** Lo que guarda una plantilla: la marca, no los datos de una propiedad. */
export const flyerStyleSchema = z.object({
  brand: text(FLYER_LIMITS.brand),
  tag: text(FLYER_LIMITS.tag),
  layout: flyerLayoutSchema.optional(),
  logo: flyerLogoSchema.optional(),
  c1: hex,
  c2: hex,
  pl: text(FLYER_LIMITS.pl),
  qrMode: z.enum(QR_MODES),
  qrl: link,
  qrt: text(FLYER_LIMITS.qrt),
});
export type FlyerStyle = z.infer<typeof flyerStyleSchema>;
export const FLYER_STYLE_KEYS = Object.keys(flyerStyleSchema.shape) as Array<keyof FlyerStyle>;

const flyerDataSchema = z.object({
  status: text(FLYER_LIMITS.status),
  title: text(FLYER_LIMITS.title),
  loc: text(FLYER_LIMITS.loc),
  price: text(FLYER_LIMITS.price),
  cur: text(FLYER_LIMITS.cur),
  fin: text(FLYER_LIMITS.fin),
  ter: text(FLYER_LIMITS.ter),
  con: text(FLYER_LIMITS.con),
  rec: text(FLYER_LIMITS.rec),
  ban: text(FLYER_LIMITS.ban),
  aut: text(FLYER_LIMITS.aut),
  niv: text(FLYER_LIMITS.niv),
  feat: text(FLYER_LIMITS.feat),
  info: text(FLYER_LIMITS.info),
  adv: text(FLYER_LIMITS.adv),
  tel: text(FLYER_LIMITS.tel),
  email: text(FLYER_LIMITS.email),
});

export const flyerValuesSchema = flyerStyleSchema.extend(flyerDataSchema.shape);
export type FlyerValues = z.infer<typeof flyerValuesSchema>;

const photoIdsSchema = z.array(z.string().min(1).max(255)).max(FLYER_MAX_PHOTOS)
  .refine((ids) => new Set(ids).size === ids.length, "Hay fotos repetidas");

/** Capa de cambios hechos a mano. Una clave ausente significa «automático». */
export const flyerEditsSchema = flyerValuesSchema.partial().extend({
  advisorUserId: z.string().max(255).optional(),
  photoIds: photoIdsSchema.optional(),
});
export type FlyerEdits = z.infer<typeof flyerEditsSchema>;

export const savedFlyerSchema = z.object({
  productId: z.string().min(1).max(255),
  templateId: z.string().min(1).max(255).nullable(),
  edits: flyerEditsSchema,
});
export type SavedFlyer = z.infer<typeof savedFlyerSchema>;

/** Un volante ya resuelto, listo para dibujarse. */
export const flyerDocSchema = z.object({
  productId: z.string().min(1).max(255),
  values: flyerValuesSchema,
  photoIds: photoIdsSchema,
  portalUrl: link,
});
export type FlyerDoc = z.infer<typeof flyerDocSchema>;

export type FlyerTemplate = { id: string; name: string; style: FlyerStyle; isDefault: boolean; canEdit: boolean };
export type FlyerAdvisor = { userId: string; name: string; phone: string; email: string; portalUrl: string };
export type FlyerVisibility = Pick<FichaDesign,
  "showPrice" | "showLocation" | "showRooms" | "showBathrooms" | "showParking" | "showSurface" |
  "showFinancing" | "showDescription" | "showAdvisor" | "showPhone" | "showPhotos">;
export type FlyerSetup = {
  baseStyle: FlyerStyle;
  visibility: FlyerVisibility;
  businessPhone: string;
  businessLogo: FlyerLogo | null;
  templates: FlyerTemplate[];
  advisors: FlyerAdvisor[];
  saved: SavedFlyer[];
  canSetDefault: boolean;
};

export type FlyerProduct = {
  id: string;
  name: string;
  price: number;
  currency: string | null;
  description: string | null;
  shortDescription: string | null;
  caracteristicas: Record<string, string> | null;
  assignedUserId: string | null;
  available: boolean;
  primaryImage: ProductImageDto | null;
  images: ProductImageDto[];
};

/** Corta en el último espacio que cabe, para no dejar una palabra a medias. */
export function shorten(value: string, max: number): string {
  const trimmed = value.trim();
  if (trimmed.length <= max) return trimmed;
  const cut = trimmed.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return (space > max * 0.6 ? cut.slice(0, space) : cut).trim();
}

const normalizeKey = (value: string) =>
  value.trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function reader(characteristics: Record<string, string> | null) {
  const entries = new Map(Object.entries(characteristics ?? {}).map(([key, value]) => [normalizeKey(key), String(value ?? "").trim()]));
  return (...keys: string[]) => {
    for (const key of keys) {
      const found = entries.get(normalizeKey(key));
      if (found) return found;
    }
    return "";
  };
}

const area = (value: string) => (/^[\d.,\s]+$/.test(value) ? `${value.trim()} m²` : value);

export function displayPhone(value: string): string {
  const digits = value.replace(/\D/g, "").replace(/^52(?:1(?=\d{10}$))?(?=\d{10}$)/, "");
  return digits.length === 10 ? `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}` : value.trim();
}

export function productPhotos(product: FlyerProduct): ProductImageDto[] {
  const images = product.images?.length ? product.images : product.primaryImage ? [product.primaryImage] : [];
  return [...images].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
}

type Automatic = Omit<FlyerValues, keyof FlyerStyle>;

export function automaticValues(product: FlyerProduct, advisor: FlyerAdvisor | undefined, setup: Pick<FlyerSetup, "visibility" | "businessPhone">): Automatic {
  const read = reader(product.caracteristicas);
  const show = setup.visibility;
  const operation = read("operación", "operation");
  const [name = "", nameLocation = ""] = product.name.split("|");
  const location = read("ubicación", "location", "dirección")
    || [read("colonia"), read("ciudad", "municipio")].filter(Boolean).join(", ")
    || nameLocation;
  const financing = read("financiamiento", "financing");
  const values: Automatic = {
    status: /^(venta|renta)$/i.test(operation) ? `En ${operation.toLowerCase()}` : operation,
    title: name,
    loc: show.showLocation ? location : "",
    price: show.showPrice && product.price > 0
      ? (product.price / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      : "",
    cur: product.currency ?? "MXN",
    fin: show.showFinancing && financing ? financingLabel(financing) : "",
    ter: show.showSurface ? area(read("superficie de terreno", "terreno", "m² de terreno")) : "",
    con: show.showSurface ? area(read("superficie de construcción", "construcción", "superficie construccion", "superficie", "m²", "m2")) : "",
    rec: show.showRooms ? read("recámaras", "recs") : "",
    ban: show.showBathrooms ? combineBathrooms(read("baños"), read("medios baños", "medio baño")) : "",
    aut: show.showParking ? read("autos", "estacionamiento") : "",
    niv: read("niveles", "plantas"),
    feat: read("amenidades", "amenities").split(/[\n,;]+/).map((item) => item.trim()).filter(Boolean).slice(0, FLYER_MAX_FEATURES).join("\n"),
    info: show.showDescription ? product.shortDescription?.trim() || product.description?.trim() || "" : "",
    adv: show.showAdvisor ? advisor?.name || "Equipo comercial" : "",
    tel: show.showPhone ? displayPhone(advisor?.phone || setup.businessPhone) : "",
    email: show.showAdvisor ? advisor?.email ?? "" : "",
  };
  for (const key of Object.keys(values) as Array<keyof Automatic>) values[key] = shorten(values[key], FLYER_LIMITS[key]);
  return values;
}

export function templateFor(setup: FlyerSetup, templateId: string | null): FlyerTemplate | undefined {
  return setup.templates.find((template) => template.id === templateId) ?? setup.templates.find((template) => template.isDefault);
}

export type ResolvedFlyer = { doc: FlyerDoc; automatic: FlyerValues; advisorUserId: string };

export function resolveFlyer(product: FlyerProduct, saved: Pick<SavedFlyer, "templateId" | "edits">, setup: FlyerSetup): ResolvedFlyer {
  const { advisorUserId: editedAdvisor, photoIds: editedPhotos, ...editedValues } = saved.edits;
  const advisorUserId = editedAdvisor ?? product.assignedUserId ?? "";
  const advisor = setup.advisors.find((candidate) => candidate.userId === advisorUserId);
  const automatic: FlyerValues = {
    ...(templateFor(setup, saved.templateId)?.style ?? setup.baseStyle),
    ...automaticValues(product, advisor, setup),
  };
  const photos = productPhotos(product);
  // Una foto borrada del inventario desaparece del volante guardado.
  const kept = editedPhotos?.filter((id) => photos.some((photo) => photo.id === id));
  const automaticPhotos = setup.visibility.showPhotos ? photos.slice(0, FLYER_MAX_PHOTOS).map((photo) => photo.id) : [];
  return {
    advisorUserId: advisor ? advisorUserId : "",
    automatic,
    doc: {
      productId: product.id,
      values: { ...automatic, ...editedValues },
      photoIds: kept && (kept.length > 0 || editedPhotos!.length === 0) ? kept : automaticPhotos,
      portalUrl: advisor?.portalUrl ?? "",
    },
  };
}

/** Destino del QR. Sin página del asesor o sin enlace propio, abre su WhatsApp. */
export function qrTarget(doc: Pick<FlyerDoc, "values" | "portalUrl">): string {
  const { qrMode, qrl, tel } = doc.values;
  if (qrMode === "link" && qrl.trim()) return qrl.trim();
  if (qrMode === "portal" && doc.portalUrl) return doc.portalUrl;
  return whatsappLink(tel);
}

export function priceLabel(value: string): string {
  const trimmed = value.trim();
  if (!/^\$?\s*[\d.,\s]+$/.test(trimmed)) return trimmed;
  const amount = Number(trimmed.replace(/[^\d.]/g, ""));
  return Number.isFinite(amount) && amount > 0
    ? `$${amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    : "";
}
