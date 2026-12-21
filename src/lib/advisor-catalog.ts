import { z } from "zod";
import { CONNECT_ARCHIVED_STATES, matchesConnectPublicationRules } from "@/lib/connect/publication-rules";

export const VISIBILITY_MODES = ["public", "unlisted", "embed_only"] as const;
export const SELECTION_MODES = ["all", "selected"] as const;
export const CONFIG_STATUSES = ["draft", "published", "archived"] as const;

export type VisibilityMode = (typeof VISIBILITY_MODES)[number];
export type SelectionMode = (typeof SELECTION_MODES)[number];
export type CatalogStatus = (typeof CONFIG_STATUSES)[number];

export type AdvisorCatalogConfigInput = {
  userId: string;
  advisorSlug: string;
  visibilityMode: VisibilityMode;
  selectionMode: SelectionMode;
  includedPropertyIds: string[];
  excludedPropertyIds: string[];
  featuredPropertyIds: string[];
  manualOrder: string[];
  status: CatalogStatus;
};

export type CatalogSnapshotProduct = {
  id: string;
  code: string;
  name: string;
  type: string;
  propertyType: string | null;
  status: string;
  zone: string | null;
  operation: string | null;
  surfaceM2: number | null;
  featured: boolean;
  shortDescription: string | null;
  description: string | null;
  characteristics: Record<string, string> | null;
  priceCents: number;
  currency: string;
  imageUrl: string | null;
};

export type AdvisorCatalogSnapshot = {
  schemaVersion: 1;
  etag: string;
  generatedAt: string;
  advisor: {
    id: string;
    name: string;
    displayName: string;
    roleTitle: string | null;
    email: string | null;
    phone: string | null;
    bio: string | null;
    visitAddress: string | null;
    socialLinks: { facebook: string | null; instagram: string | null; tiktok: string | null };
    slug: string;
    photoUrl: string | null;
  };
  branding: {
    headline: string;
    subtitle: string;
    description: string;
    logoUrl: string | null;
    theme: { key: string; version: number; tokens: Record<string, string> } | null;
  };
  whatsapp: { number: string; messageTemplate: string };
  visibility: VisibilityMode;
  filters: { mode: SelectionMode; sort: string; featuredOnly: boolean };
  properties: CatalogSnapshotProduct[];
  meta: { total: number; returned: number; truncated: boolean };
};

export type CatalogAccessFailure = {
  ok: false;
  status: 401 | 403 | 404 | 409 | 422;
  code: string;
  message: string;
};

export type CatalogAccessSuccess = { ok: true; snapshot: AdvisorCatalogSnapshot };
export type CatalogAccessResult = CatalogAccessSuccess | CatalogAccessFailure;

const idList = z.array(z.string().min(1).max(255)).max(500);

export const catalogConfigSchema = z.object({
  userId: z.string().min(1).max(255),
  advisorSlug: z.string().min(1).max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  visibilityMode: z.enum(VISIBILITY_MODES),
  selectionMode: z.enum(SELECTION_MODES),
  includedPropertyIds: idList.default([]),
  excludedPropertyIds: idList.default([]),
  featuredPropertyIds: idList.default([]),
  manualOrder: idList.default([]),
  status: z.enum(CONFIG_STATUSES),
});

export const themeManifestSchema = z.object({
  version: z.literal(1),
  name: z.string().trim().min(1).max(80),
  entry: z.string().trim().regex(/^[A-Za-z0-9._-]+$/),
  slots: z.array(z.enum(["advisor", "branding", "properties", "whatsapp"])).min(1),
  tokens: z.record(z.string().regex(/^--[a-z0-9-]+$/), z.string().max(120)).default({}),
  assets: z.array(z.string().trim().regex(/^[A-Za-z0-9._/-]+$/).refine((v) => !v.includes(".."))).max(80).default([]),
});

export type ThemeManifest = z.infer<typeof themeManifestSchema>;

export const landingAssignmentSchema = z.object({
  configId: z.string().min(1).max(255),
  themeId: z.string().min(1).max(255),
  customOverrides: z.object({
    primaryColor: z.string().regex(/^#[0-9a-fA-F]{3,8}$/).optional(),
    logoUrl: z.string().url().max(1024).optional(),
    ctaLabel: z.string().trim().min(1).max(80).optional(),
  }).default({}),
  publishedUrlSlug: z.string().min(1).max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).nullable(),
  isActive: z.boolean().default(true),
});

/** URL completa de la página donde se pega el iframe: conserva la subruta. */
export function normalizeTargetPageUrl(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) throw new Error("Indica la URL completa de la página destino.");
  if (trimmed.includes("..")) throw new Error("La ruta no puede contener segmentos relativos.");
  const url = new URL(trimmed.includes("://") ? trimmed : `https://${trimmed}`);
  const localHttp = url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
  if ((url.protocol !== "https:" && !localHttp) || url.username || url.password || url.hash) {
    throw new Error("Usa una URL HTTPS absoluta, sin credenciales ni fragmento.");
  }
  return url.toString();
}

/** Coincidencia estricta de ruta: el referer debe estar bajo la página destino. */
export function matchesTargetPath(referer: string | null, targetPageUrl: string | null): boolean {
  if (!targetPageUrl) return true;
  try {
    const refererPath = new URL(referer ?? "").pathname;
    const targetPath = new URL(targetPageUrl).pathname;
    return refererPath === targetPath || refererPath.startsWith(targetPath);
  } catch {
    return false;
  }
}

export type SelectionCandidate = {
  id: string;
  tipo: string;
  estado: string | null;
  caracteristicas: Record<string, string> | null;
  available: boolean | null;
};

/**
 * Selección persistida, aplicada en memoria sobre una sola consulta de catálogo.
 * Reutiliza las reglas de publicación de Connect y añade featured/orden manual.
 */
export function selectAdvisorProducts<T extends SelectionCandidate>(
  products: T[],
  options: {
    selectionMode: SelectionMode;
    includedPropertyIds: string[];
    excludedPropertyIds: string[];
    featuredPropertyIds: string[];
    manualOrder: string[];
    showProperties: boolean;
    showProducts: boolean;
  }
): T[] {
  const rules: Record<string, unknown> = {
    tipos: [
      ...(options.showProperties ? ["inmueble"] : []),
      ...(options.showProducts ? ["producto"] : []),
    ],
    modo: options.selectionMode === "selected" ? "seleccionados" : "todos",
    seleccionados: options.selectionMode === "selected" ? options.includedPropertyIds : [],
    excluidos: options.excludedPropertyIds,
  };
  const featured = new Set(options.featuredPropertyIds);
  const order = new Map(options.manualOrder.map((id, index) => [id, index]));
  const selected = products.filter((product) => {
    if (!matchesConnectPublicationRules(product, rules)) return false;
    if ((CONNECT_ARCHIVED_STATES as readonly string[]).includes(product.estado ?? "")) return false;
    return true;
  });
  return selected.sort((a, b) => {
    const aRank = order.get(a.id) ?? Number.MAX_SAFE_INTEGER;
    const bRank = order.get(b.id) ?? Number.MAX_SAFE_INTEGER;
    if (aRank !== bRank) return aRank - bRank;
    if (featured.has(a.id) !== featured.has(b.id)) return featured.has(a.id) ? -1 : 1;
    return a.id.localeCompare(b.id);
  });
}

export function catalogEtag(input: {
  configVersion: number;
  configUpdatedAt: Date;
  themeVersion: number | null;
  maxProductUpdatedAt: Date | null;
}): string {
  const parts = [
    `c${input.configVersion}`,
    input.configUpdatedAt.getTime(),
    input.themeVersion == null ? "n" : `t${input.themeVersion}`,
    input.maxProductUpdatedAt?.getTime() ?? 0,
  ];
  return `W/"${parts.join("-")}"`;
}
