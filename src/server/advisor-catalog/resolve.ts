import { listProjectMembers } from "@/server/projects/members";
import { getBusinessSettings } from "@/server/business-settings";
import { listCatalogProducts } from "@/server/catalog/service";
import { primaryImagesByProducts } from "@/server/catalog/images";
import { getAdvisorPortal, getAdvisorPortalBySlug } from "@/server/advisor-portal/service";
import { verifyWebLinkCode, originFromReferer, webLinkCodeHash } from "@/server/advisor-portal/web-link";
import { inventoryCodeFromId } from "@/lib/catalog/code";
import {
  catalogEtag,
  matchesTargetPath,
  selectAdvisorProducts,
  type AdvisorCatalogSnapshot,
  type CatalogAccessResult,
  type CatalogSnapshotProduct,
  type SelectionMode,
  type VisibilityMode,
} from "@/lib/advisor-catalog";
import {
  getAssignment,
  getAssignmentBySlug,
  getBindingByTokenHash,
  getCatalogConfigBySlug,
  getCatalogConfigByUser,
  getTheme,
  markBindingVerified,
} from "./service";

export type ResolveCatalogOptions = {
  organizationId: string;
  slug: string;
  mode: "public" | "embed" | "landing";
  embedToken?: string | null;
  referer?: string | null;
  landingSlug?: string | null;
};

function characteristic(product: { caracteristicas?: Record<string, string> | null }, names: string[]): string | null {
  const entries = Object.entries(product.caracteristicas ?? {});
  for (const name of names) {
    const found = entries.find(([key]) => key.trim().toLocaleLowerCase("es-MX") === name.toLocaleLowerCase("es-MX"));
    if (found?.[1]) return found[1];
  }
  return null;
}

function fail(status: 401 | 403 | 404 | 409 | 422, code: string, message: string): CatalogAccessResult {
  return { ok: false, status, code, message };
}

/**
 * Único punto de resolución de los tres modos: link público, landing con tema
 * e iframe embebido. Todos comparten el mismo snapshot filtrado.
 */
export async function resolveAdvisorCatalog(options: ResolveCatalogOptions): Promise<CatalogAccessResult> {
  let config = await getCatalogConfigBySlug(options.organizationId, options.slug);
  if (!config) {
    const legacyPortal = await getAdvisorPortalBySlug(options.organizationId, options.slug);
    if (legacyPortal) config = await getCatalogConfigByUser(options.organizationId, legacyPortal.userId);
  }
  if (!config || config.status !== "published") {
    return fail(404, "catalog_not_found", "El catálogo solicitado no existe o no está publicado.");
  }

  const portal = await getAdvisorPortal(options.organizationId, config.userId);
  if (!portal?.enabled) {
    return fail(404, "catalog_not_found", "El catálogo del asesor no está publicado.");
  }

  const origin = originFromReferer(options.referer ?? null);
  let bindingId: string | null = null;
  let bindingAllowedOrigins: string[] = [];
  let bindingTargetUrl: string | null = null;
  let pathnameStrict = false;

  if (options.mode === "embed") {
    const token = options.embedToken?.trim() ?? "";
    if (!token || !token.startsWith("wlc_")) {
      return fail(401, "invalid_embed_token", "El código de vinculación no es válido.");
    }
    const tokenHash = webLinkCodeHash(token);
    const binding = await getBindingByTokenHash(tokenHash);
    if (!binding || binding.organizationId !== options.organizationId || binding.configId !== config.id) {
      return fail(401, "invalid_embed_token", "El código de vinculación no es válido para este catálogo.");
    }
    if (binding.status !== "active" || (binding.expiresAt && binding.expiresAt.getTime() <= Date.now())) {
      return fail(403, "embed_revoked", "El vínculo fue revocado o expiró. Genera uno nuevo en el CRM.");
    }
    if (!verifyWebLinkCode(token, binding.tokenHash)) {
      return fail(401, "invalid_embed_token", "El código de vinculación no es válido.");
    }
    bindingAllowedOrigins = binding.allowedOrigins ?? [];
    bindingTargetUrl = binding.targetPageUrl ?? null;
    pathnameStrict = binding.pathnameStrict;
    bindingId = binding.id;
  } else if (config.visibilityMode === "embed_only") {
    return fail(403, "embed_required", "Este catálogo solo está disponible mediante su vínculo autorizado.");
  }

  const allowedOrigins = bindingAllowedOrigins.length ? bindingAllowedOrigins : [portal.websiteOrigin].filter((value): value is string => Boolean(value));
  if (options.mode === "embed") {
    if (!origin || !allowedOrigins.includes(origin)) {
      return fail(409, "origin_not_allowed", "El dominio que carga este catálogo no está autorizado.");
    }
    if (pathnameStrict && !matchesTargetPath(options.referer ?? null, bindingTargetUrl)) {
      return fail(409, "origin_not_allowed", "La página que carga el catálogo no coincide con la URL autorizada.");
    }
    if (bindingId) await markBindingVerified(options.organizationId, bindingId);
  }

  const [members, rows, business] = await Promise.all([
    listProjectMembers(options.organizationId),
    listCatalogProducts(options.organizationId, { limit: null }),
    getBusinessSettings(options.organizationId),
  ]);
  const member = members.find((item) => item.userId === config.userId);
  if (!member) return fail(404, "catalog_not_found", "El asesor ya no pertenece a este negocio.");

  const products = selectAdvisorProducts(rows, {
    selectionMode: "all",
    includedPropertyIds: [],
    excludedPropertyIds: [],
    featuredPropertyIds: [],
    manualOrder: [],
    showProperties: true,
    showProducts: false,
  });

  const images = await primaryImagesByProducts(options.organizationId, products.map((product) => product.id));
  const snapshotProducts: CatalogSnapshotProduct[] = products.map((product) => {
    const image = images[product.id];
    const code = characteristic(product, ["codigo", "código", "code"]) ?? inventoryCodeFromId(product.id);
    const surface = characteristic(product, ["superficie", "m2", "m²"]);
    const publicCharacteristics = Object.fromEntries(Object.entries(product.caracteristicas ?? {}).filter(([key]) =>
      !/(asesor.?id|comisi[oó]n|honorario|propietario|owner|dueño|dueno|nota.?interna|observaci[oó]n.?interna|documento)/i.test(key)
    ));
    return {
      id: product.id,
      code,
      name: product.name,
      type: product.tipo,
      propertyType: characteristic(product, ["subtipo", "tipo de propiedad", "property type"]),
      status: product.estado,
      zone: characteristic(product, ["zona", "ubicacion", "ubicación", "ciudad"]),
      operation: characteristic(product, ["operacion", "operación", "operation"]),
      surfaceM2: surface ? Number(surface.replace(/[^\d.]/g, "")) || null : null,
      featured: false,
      shortDescription: product.shortDescription ?? null,
      description: product.description ?? null,
      characteristics: publicCharacteristics,
      priceCents: product.price,
      currency: product.currency ?? "MXN",
      imageUrl: image?.fichaUrl ?? image?.url ?? null,
    };
  });

  let theme: AdvisorCatalogSnapshot["branding"]["theme"] = null;
  if (options.mode === "landing" || options.landingSlug) {
    const assignment = options.landingSlug
      ? await getAssignmentBySlug(options.organizationId, options.landingSlug)
      : await getAssignment(options.organizationId, config.id);
    if (assignment?.isActive) {
      const record = await getTheme(options.organizationId, assignment.themeId);
      if (record && record.status === "published" && record.version === assignment.themeVersion) {
        const manifest = record.manifest as { tokens?: Record<string, string>; name?: string };
        theme = {
          key: record.themeKey,
          version: record.version,
          tokens: { ...(manifest.tokens ?? {}) },
        };
      }
    }
  }

  const maxProductUpdatedAt = products.reduce<Date | null>((latest, product) => {
    const value = product.updatedAt instanceof Date ? product.updatedAt : new Date(product.updatedAt);
    return !latest || value.getTime() > latest.getTime() ? value : latest;
  }, null);

  return {
    ok: true,
    snapshot: {
      schemaVersion: 1,
      etag: catalogEtag({
        configVersion: config.configVersion,
        configUpdatedAt: config.updatedAt,
        themeVersion: theme?.version ?? null,
        maxProductUpdatedAt,
      }),
      generatedAt: new Date().toISOString(),
      advisor: {
        id: config.userId,
        name: member.name || member.email,
        displayName: portal.displayName?.trim() || member.name || member.email,
        roleTitle: portal.roleTitle || null,
        email: portal.publicEmail || null,
        phone: portal.phone || null,
        bio: portal.bio || null,
        visitAddress: portal.visitAddress || null,
        socialLinks: portal.socialLinks ?? { facebook: null, instagram: null, tiktok: null },
        slug: config.advisorSlug,
        photoUrl: portal.photoPath ? `/api/media/public/${options.organizationId}/${portal.photoPath}` : null,
      },
      branding: {
        headline: portal.headline,
        subtitle: portal.subtitle,
        description: portal.description,
        logoUrl: portal.logoPath
          ? `/api/media/public/${options.organizationId}/${portal.logoPath}`
          : business.logoUrl ?? null,
        theme,
      },
      whatsapp: { number: portal.whatsappNumber, messageTemplate: portal.whatsappMessage },
      visibility: config.visibilityMode as VisibilityMode,
      filters: { mode: config.selectionMode as SelectionMode, sort: config.manualOrder.length ? "manual" : "recent", featuredOnly: false },
      properties: snapshotProducts,
      meta: { total: snapshotProducts.length, returned: snapshotProducts.length, truncated: false },
    },
  };
}
