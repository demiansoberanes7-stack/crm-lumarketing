import { z } from "zod";

/** Lo que se puede purgar desde Ajustes → Rendimiento y recursos. */
export const LEFTOVER_ROW_CATEGORIES = [
  "contacts", "leads", "properties", "quotes", "projects", "tasks", "suppliers",
] as const;
/** Archivos que ya no pertenecen a ningún registro: se borran por tandas, sin elegir. */
export const LEFTOVER_FILE_CATEGORIES = ["chatFiles", "documents", "propertyPhotos"] as const;

export type LeftoverRowCategory = (typeof LEFTOVER_ROW_CATEGORIES)[number];
export type LeftoverFileCategory = (typeof LEFTOVER_FILE_CATEGORIES)[number];
export type LeftoverCategory = LeftoverRowCategory | LeftoverFileCategory;

export const LEFTOVER_CONFIRMATION = "BORRAR";
/** Filas que se listan y archivos que se borran por tanda. */
export const LEFTOVER_BATCH = 200;

export type LeftoverItem = {
  id: string;
  name: string;
  detail: string | null;
  removedAt: string;
  /** Vínculos con datos vigentes que impiden borrarlo. Vacío = se puede borrar. */
  blockedBy: string[];
};

export type LeftoverGroup = {
  key: LeftoverCategory;
  label: string;
  description: string;
  total: number;
  /** Solo en las categorías de registros. */
  items: LeftoverItem[] | null;
};

export type LeftoversOverview = {
  organizationName: string;
  backup: { ready: boolean; message: string | null };
  groups: LeftoverGroup[];
};

export type LeftoversImpact = { total: number; affected: Array<{ label: string; count: number }> };

const target = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("rows"),
    category: z.enum(LEFTOVER_ROW_CATEGORIES),
    ids: z.array(z.string().min(1).max(255)).min(1).max(LEFTOVER_BATCH)
      .refine((ids) => new Set(ids).size === ids.length, "No repitas registros."),
  }).strict(),
  z.object({ kind: z.literal("files"), category: z.enum(LEFTOVER_FILE_CATEGORIES) }).strict(),
]);

export type LeftoverTarget = z.infer<typeof target>;

export const leftoversRequestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("preview"), target }).strict(),
  z.object({ action: z.literal("delete"), target, confirmation: z.literal(LEFTOVER_CONFIRMATION) }).strict(),
]);
