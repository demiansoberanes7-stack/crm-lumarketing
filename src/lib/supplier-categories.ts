import { z } from "zod";

/** `value` es lo que guarda cada proveedor y no cambia al renombrar. */
export type SupplierCategory = { value: string; label: string; hidden?: boolean };
export const SUPPLIER_CATEGORY_MAX = 20;
export const DEFAULT_SUPPLIER_CATEGORIES: SupplierCategory[] = [
  { value: "servicios", label: "Servicios" },
  { value: "materiales", label: "Materiales" },
  { value: "tecnologia", label: "Tecnología" },
  { value: "logistica", label: "Logística" },
  { value: "profesionales", label: "Profesionales" },
  { value: "otro", label: "Otro" },
];

const plain = (label: string) => label.trim().toLocaleLowerCase("es-MX");
/** Una categoría quitada queda oculta: los proveedores que la usan no pierden su nombre. */
export const supplierCategoriesSchema = z.array(z.object({
  value: z.string().regex(/^[a-z0-9_-]{1,50}$/),
  label: z.string().trim().min(1, "Escribe un nombre para cada categoría.").max(50),
  hidden: z.boolean().optional(),
})).max(60).superRefine((list, context) => {
  const visible = list.filter((item) => !item.hidden);
  if (visible.length > SUPPLIER_CATEGORY_MAX) context.addIssue({ code: "custom", message: `Máximo ${SUPPLIER_CATEGORY_MAX} categorías.` });
  if (new Set(visible.map((item) => plain(item.label))).size !== visible.length) context.addIssue({ code: "custom", message: "Hay dos categorías con el mismo nombre." });
  if (new Set(list.map((item) => item.value)).size !== list.length) context.addIssue({ code: "custom", message: "Hay una categoría repetida." });
});

export const categoryLabel = (categories: SupplierCategory[], value: string | null) =>
  value ? categories.find((item) => item.value === value)?.label ?? value : null;

const TONES = ["bg-info-tint text-info", "bg-warning-tint text-warning-text", "bg-brand-tint text-brand-text", "bg-success-tint text-success-text", "bg-danger-tint text-danger-text"];
/** Color estable por categoría, también en las que inventa cada negocio. */
export function categoryTone(value: string | null): string {
  if (!value || value === "otro") return "bg-subtle text-text-2";
  const known = DEFAULT_SUPPLIER_CATEGORIES.findIndex((item) => item.value === value);
  const at = known >= 0 ? known : [...value].reduce((sum, char) => sum + char.charCodeAt(0), 0);
  return TONES[at % TONES.length]!;
}
