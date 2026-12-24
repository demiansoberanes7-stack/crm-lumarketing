import { z } from "zod";
import { FLYER_LIMITS, FLYERS_PER_SHEET } from "./model";

/**
 * Volante de diseño libre (sección Volantes): misma estructura que el de una
 * propiedad, pero nada viene del inventario ni del equipo. Todo se escribe.
 */
export const FREE_FLYER_SPECS = 6;
export const FREE_FLYER_NAME_MAX = 80;
export const FREE_FLYER_LIMITS = {
  brand: FLYER_LIMITS.brand, tag: FLYER_LIMITS.tag, status: FLYER_LIMITS.status, title: FLYER_LIMITS.title, loc: FLYER_LIMITS.loc,
  pl: FLYER_LIMITS.pl, price: FLYER_LIMITS.price, cur: FLYER_LIMITS.cur, fin: FLYER_LIMITS.fin, feat: FLYER_LIMITS.feat, info: FLYER_LIMITS.info,
  lbl: 20, adv: FLYER_LIMITS.adv, tel: FLYER_LIMITS.tel, email: FLYER_LIMITS.email, qrt: FLYER_LIMITS.qrt, spec: 14,
} as const;

const text = (key: keyof typeof FREE_FLYER_LIMITS) => z.string().max(FREE_FLYER_LIMITS[key], `Máximo ${FREE_FLYER_LIMITS[key]} caracteres`);
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Color inválido");

export const freeFlyerSchema = z.object({
  brand: text("brand"), tag: text("tag"), status: text("status"), title: text("title"), loc: text("loc"),
  pl: text("pl"), price: text("price"), cur: text("cur"), fin: text("fin"), feat: text("feat"), info: text("info"),
  lbl: text("lbl"), adv: text("adv"), tel: text("tel"), email: text("email"), qrt: text("qrt"),
  c1: hex, c2: hex, background: hex, ink: hex,
  specs: z.array(z.object({ label: text("spec"), value: text("spec") })).length(FREE_FLYER_SPECS),
  photo: z.string().regex(/^fph_[\w-]{1,60}$/, "Foto inválida").nullable(),
  // Los volantes guardados antes de esta opción no la traen.
  photoShape: z.enum(["wide", "square"]).default("wide"),
});
export type FreeFlyer = z.infer<typeof freeFlyerSchema>;

/** Una foto casi cuadrada (1080 × 1080) se muestra completa; las demás, en horizontal. */
export function photoShapeFor(width: number, height: number): FreeFlyer["photoShape"] {
  return Math.abs(width / height - 1) <= 0.1 ? "square" : "wide";
}

/** Una hoja: cuatro volantes, iguales o distintos. */
export const freeFlyerSheetSchema = z.array(freeFlyerSchema).length(FLYERS_PER_SHEET);
export type SavedFreeFlyer = { id: string; name: string; designs: FreeFlyer[]; updatedAt: string };

export const FREE_FLYER_DEFAULT: FreeFlyer = {
  brand: "Tu marca", tag: "Tu frase aquí", status: "Nuevo", title: "Título de tu volante", loc: "Lugar o fecha",
  pl: "Precio", price: "", cur: "MXN", fin: "", feat: "Primera ventaja\nSegunda ventaja\nTercera ventaja", info: "Cuenta aquí de qué se trata.",
  lbl: "Informes", adv: "Tu nombre", tel: "", email: "", qrt: "Escríbenos",
  c1: "#243a8f", c2: "#f59e0b", background: "#ffffff", ink: "#141824",
  specs: Array.from({ length: FREE_FLYER_SPECS }, () => ({ label: "", value: "" })),
  photo: null,
  photoShape: "wide",
};
