import { catalogShortPath } from "@/server/catalog/short-links";
import { cache } from "react";
import { desc, eq, inArray, notInArray, or, type SQL } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import {
  inventoryLandingPath,
  LANDING_HIDDEN_STATES,
  LANDING_PAGE_SIZE,
  measurementId,
  landingLogo,
  landingPage,
  landingTypes,
  landingWhatsapp,
  toLandingItem,
  type InventoryLanding,
  type LandingItem,
  type LandingPhoto,
} from "@/lib/inventory-landing";
import { matchesAllTerms } from "@/lib/search";
import { getBrandingContext } from "@/server/branding";
import { getBusinessSettings } from "@/server/business-settings";
import { galleryByProducts, primaryImagesByProducts } from "@/server/catalog/images";
import { getInventoryMode } from "@/server/catalog/inventory-settings";
import { readOrganizationMetadata, updateOrganizationMetadata } from "@/server/organization-metadata";

/**
 * Landing pública del inventario de UN negocio. Apagada hasta que alguien de
 * administración la comparte; apagada responde igual que un negocio que no existe.
 */
const KEY = "inventoryLanding";

function isEnabled(metadata: Record<string, unknown> | null): boolean {
  return (metadata?.[KEY] as { enabled?: unknown } | undefined)?.enabled === true;
}

/** Recibir propiedades del público: apagado hasta que administración lo encienda, y solo con la página encendida. */
function acceptsSubmissions(metadata: Record<string, unknown> | null): boolean {
  return isEnabled(metadata) && (metadata?.[KEY] as { submissions?: unknown }).submissions === true;
}

/** Recibir a quien quiera ser asesor: apagado hasta que administración lo encienda, y solo con la página encendida. */
function acceptsAdvisors(metadata: Record<string, unknown> | null): boolean {
  return isEnabled(metadata) && (metadata?.[KEY] as { recruits?: unknown }).recruits === true;
}

/** A quién le escriben cuando el asesor no guardó el suyo: el teléfono de la marca. Lo que alguien haya guardado antes queda de respaldo. */
function whatsappOf(brandPhone: string, metadata: Record<string, unknown> | null): string {
  return landingWhatsapp(brandPhone) || savedWhatsapp(metadata);
}

function savedWhatsapp(metadata: Record<string, unknown> | null): string {
  return landingWhatsapp((metadata?.[KEY] as { whatsapp?: unknown } | undefined)?.whatsapp);
}

const analyticsOf = (metadata: Record<string, unknown> | null) => measurementId((metadata?.[KEY] as { analyticsId?: unknown } | undefined)?.analyticsId);

/** Solo si está encendida: el cascarón lo pregunta en cada pantalla y no necesita el enlace. */
export async function inventoryLandingEnabled(organizationId: string): Promise<boolean> {
  return isEnabled(await readOrganizationMetadata(organizationId));
}

export async function getInventoryLanding(organizationId: string): Promise<InventoryLanding> {
  const [metadata, rows] = await Promise.all([
    readOrganizationMetadata(organizationId),
    getDb().select({ slug: schema.organization.slug, name: schema.organization.name }).from(schema.organization)
      .where(eq(schema.organization.id, organizationId)).limit(1),
  ]);
  const enabled = isEnabled(metadata);
  const path = inventoryLandingPath(rows[0]?.slug || organizationId);
  const brand = await getBusinessSettings(organizationId);
  const name = enabled ? brand.companyName || (metadata?.branding as { name?: string } | undefined)?.name?.trim() || rows[0]?.name || "catalogo" : "";
  return { enabled, short: enabled ? await catalogShortPath(organizationId, name) : path, submissions: acceptsSubmissions(metadata), recruits: acceptsAdvisors(metadata), whatsapp: whatsappOf(brand.phone, metadata), analyticsId: analyticsOf(metadata), path };
}

export async function saveInventoryLanding(organizationId: string, change: { enabled?: boolean; submissions?: boolean; recruits?: boolean; whatsapp?: string; analyticsId?: string }): Promise<void> {
  await updateOrganizationMetadata(organizationId, (metadata) => {
    metadata[KEY] = { ...(metadata[KEY] as object | undefined), ...change };
  });
}

/** `cache`: el título de la pestaña y la página comparten la misma consulta. */
export const resolveLandingBusiness = cache(async (slug: string) => {
  if (!/^[\w-]{1,255}$/.test(slug)) return null;
  const rows = await getDb()
    .select({ id: schema.organization.id, slug: schema.organization.slug, name: schema.organization.name })
    .from(schema.organization)
    .where(or(eq(schema.organization.slug, slug), eq(schema.organization.id, slug)))
    .limit(2);
  const organization = rows.find((row) => row.slug === slug) ?? rows[0];
  const metadata = organization ? await readOrganizationMetadata(organization.id) : null;
  if (!organization || !isEnabled(metadata)) return null;
  const [{ branding }, business, mode] = await Promise.all([
    getBrandingContext(organization.id),
    getBusinessSettings(organization.id),
    getInventoryMode(organization.id),
  ]);
  return {
    organizationId: organization.id,
    path: inventoryLandingPath(organization.slug || organization.id),
    // Sin nombre configurado, `branding.name` trae el de fábrica: ese no es el suyo.
    name: business.companyName || (metadata?.branding as { name?: string } | undefined)?.name?.trim() || organization.name,
    branding,
    logoUrl: landingLogo(business.logoUrl),
    mode,
    whatsapp: whatsappOf(business.phone, metadata),
    recruits: acceptsAdvisors(metadata),
    analyticsId: analyticsOf(metadata),
    submissions: mode !== "productos" && acceptsSubmissions(metadata),
  };
});

export type LandingBusiness = NonNullable<Awaited<ReturnType<typeof resolveLandingBusiness>>>;

const COLUMNS = {
  id: schema.catalogProduct.id,
  tipo: schema.catalogProduct.tipo,
  name: schema.catalogProduct.name,
  price: schema.catalogProduct.price,
  currency: schema.catalogProduct.currency,
  estado: schema.catalogProduct.estado,
  caracteristicas: schema.catalogProduct.caracteristicas,
};

function published(business: LandingBusiness, ...extra: SQL[]) {
  return scoped(
    schema.catalogProduct.organizationId,
    business.organizationId,
    eq(schema.catalogProduct.available, true),
    notInArray(schema.catalogProduct.estado, LANDING_HIDDEN_STATES),
    inArray(schema.catalogProduct.tipo, landingTypes(business.mode)),
    ...extra
  );
}

export async function listLandingItems(business: LandingBusiness, query: string, requestedPage: unknown) {
  const rows = await getDb()
    .select(COLUMNS)
    .from(schema.catalogProduct)
    .where(published(business))
    .orderBy(desc(schema.catalogProduct.createdAt), desc(schema.catalogProduct.id));
  // La lista no pinta la descripción, así que tampoco la trae de la base.
  const items = rows
    .map((row) => toLandingItem({ ...row, description: null, shortDescription: null, longDescription: null }))
    .filter((item) => matchesAllTerms(query, { text: [item.title, item.code, item.kind, item.location, item.price] }));
  const page = landingPage(requestedPage, items.length);
  const visible = items.slice((page - 1) * LANDING_PAGE_SIZE, page * LANDING_PAGE_SIZE);
  const covers = await primaryImagesByProducts(business.organizationId, visible.map((item) => item.id));
  return {
    total: items.length,
    page,
    pages: Math.max(1, Math.ceil(items.length / LANDING_PAGE_SIZE)),
    items: visible.map((item) => {
      const cover = covers[item.id];
      return { ...item, photo: cover ? { url: cover.url, alt: cover.altText ?? item.title } : null };
    }),
  };
}

export const findLandingItem = cache(async (
  business: LandingBusiness,
  id: string
): Promise<(LandingItem & { photos: LandingPhoto[] }) | null> => {
  const [row] = await getDb()
    .select({
      ...COLUMNS,
      description: schema.catalogProduct.description,
      shortDescription: schema.catalogProduct.shortDescription,
      longDescription: schema.catalogProduct.longDescription,
    })
    .from(schema.catalogProduct)
    .where(published(business, eq(schema.catalogProduct.id, id)))
    .limit(1);
  if (!row) return null;
  const item = toLandingItem(row);
  const gallery = (await galleryByProducts(business.organizationId, [id]))[id] ?? [];
  return {
    ...item,
    photos: [...gallery]
      .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary))
      .map((image) => ({ url: image.url, alt: image.altText ?? item.title })),
  };
});
