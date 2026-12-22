import { and, asc, eq, inArray } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { getEnv } from "@/lib/env";
import {
  isOrganizationIncluded,
  isItemIncluded,
  isPublishable,
  toChannelProperty,
  type ChannelProperty,
  type ChannelRule,
} from "@/lib/global-channel/property";
import { galleryByProducts } from "@/server/catalog/images";
import { ensureAdvisorPortalSchema } from "@/server/advisor-portal/schema";
import type { GlobalChannelRow } from "./authorize";

/**
 * ÚNICO archivo que lee propiedades de varios negocios a la vez. El cruce está
 * autorizado por ADR-003 y solo entrega lo publicado y lo incluido en el canal.
 */
export type ChannelInstance = { id: string; name: string; properties: ChannelProperty[] };

export async function channelRules(channelId: string): Promise<ChannelRule[]> {
  return getDb()
    .select({
      organizationId: schema.globalChannelRule.organizationId,
      productId: schema.globalChannelRule.productId,
      included: schema.globalChannelRule.included,
    })
    .from(schema.globalChannelRule)
    .where(eq(schema.globalChannelRule.channelId, channelId));
}

function listOrganizations() {
  return getDb()
    .select({ id: schema.organization.id, name: schema.organization.name })
    .from(schema.organization)
    .orderBy(asc(schema.organization.createdAt), asc(schema.organization.id));
}

async function publishableItems(organizationId: string) {
  const rows = await getDb()
    .select()
    .from(schema.catalogProduct)
    .where(scoped(schema.catalogProduct.organizationId, organizationId))
    // Los inmuebles primero: el panel y la web los listan antes que los productos.
    .orderBy(asc(schema.catalogProduct.tipo), asc(schema.catalogProduct.name), asc(schema.catalogProduct.id));
  return rows.filter(isPublishable);
}

export async function globalInventory(channel: GlobalChannelRow): Promise<ChannelInstance[]> {
  const [organizations, rules] = await Promise.all([listOrganizations(), channelRules(channel.id)]);
  const crmBaseUrl = getEnv().APP_BASE_URL;
  const instances: ChannelInstance[] = [];
  // En serie: una instalación con muchos negocios no debe agotar el pool.
  for (const org of organizations) {
    const products = (await publishableItems(org.id)).filter((p) => isItemIncluded(rules, p));
    if (products.length === 0 && !isOrganizationIncluded(rules, org.id)) continue;
    const galleries = await galleryByProducts(org.id, products.map((p) => p.id));
    instances.push({
      id: org.id,
      name: org.name,
      properties: products.map((product) => {
        // La portada primero, aunque no sea la primera de la tira.
        const images = [...(galleries[product.id] ?? [])].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
        return toChannelProperty(product, images.map((image) => image.url), { crmBaseUrl, siteUrl: channel.siteUrl });
      }),
    });
  }
  return instances;
}

/** Vista del panel: todo lo publicable, marcado con lo que el canal entrega hoy. */
export async function channelSelection(channel: GlobalChannelRow) {
  const [organizations, rules] = await Promise.all([listOrganizations(), channelRules(channel.id)]);
  const instances = [];
  for (const org of organizations) {
    const products = await publishableItems(org.id);
    instances.push({
      id: org.id,
      name: org.name,
      included: isOrganizationIncluded(rules, org.id),
      properties: products.map((p) => ({
        id: p.id,
        name: p.name,
        tipo: p.tipo,
        included: isItemIncluded(rules, p),
      })),
    });
  }
  return instances;
}

/** Artículo que el canal entrega ahora mismo: solo esos pueden citarse en un lead. */
export async function findChannelProperty(
  channelId: string,
  productId: string
): Promise<{ name: string; organizationName: string } | null> {
  const [product] = await getDb()
    .select({ item: schema.catalogProduct, organizationName: schema.organization.name })
    .from(schema.catalogProduct)
    .innerJoin(schema.organization, eq(schema.organization.id, schema.catalogProduct.organizationId))
    .where(eq(schema.catalogProduct.id, productId))
    .limit(1);
  if (!product || !isPublishable(product.item)) return null;
  if (!isItemIncluded(await channelRules(channelId), product.item)) return null;
  return { name: product.item.name, organizationName: product.organizationName };
}

/**
 * Asesores con portal activo en los negocios incluidos. Solo datos que ellos
 * publicaron en su portal: el correo de acceso al CRM nunca sale.
 */
export async function globalTeam(channel: GlobalChannelRow) {
  await ensureAdvisorPortalSchema();
  const [organizations, rules] = await Promise.all([listOrganizations(), channelRules(channel.id)]);
  const included = organizations.filter((org) => isOrganizationIncluded(rules, org.id));
  if (included.length === 0) return [];
  const names = new Map(included.map((org) => [org.id, org.name]));
  const rows = await getDb()
    .select({ portal: schema.advisorPortal, userName: schema.user.name })
    .from(schema.advisorPortal)
    .innerJoin(schema.user, eq(schema.user.id, schema.advisorPortal.userId))
    // La membresía vigente manda: quien salió del equipo deja de publicarse.
    .innerJoin(schema.member, and(
      eq(schema.member.userId, schema.advisorPortal.userId),
      eq(schema.member.organizationId, schema.advisorPortal.organizationId)
    ))
    .where(and(
      eq(schema.advisorPortal.enabled, true),
      inArray(schema.advisorPortal.organizationId, [...names.keys()])
    ))
    .orderBy(asc(schema.user.name));
  const base = getEnv().APP_BASE_URL.replace(/\/+$/, "");
  return rows.map(({ portal, userName }) => ({
    id: portal.id,
    name: portal.displayName || userName,
    role: portal.roleTitle || "Asesor inmobiliario",
    phone: portal.phone || portal.whatsappNumber || null,
    email: portal.publicEmail || null,
    avatar: portal.photoPath ? `${base}/api/media/public/${portal.organizationId}/${portal.photoPath}` : null,
    instanceId: portal.organizationId,
    instanceName: names.get(portal.organizationId) ?? "",
  }));
}
