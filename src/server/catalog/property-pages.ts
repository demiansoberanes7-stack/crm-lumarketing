import { and, eq, inArray } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { getEnv } from "@/lib/env";
import { LANDING_HIDDEN_STATES, landingTypes, propertyPage, type MyLanding, type PropertyPage } from "@/lib/inventory-landing";
import { getInventoryLanding } from "@/server/catalog/inventory-landing";
import { getInventoryMode } from "@/server/catalog/inventory-settings";
import { itemShortPaths } from "@/server/catalog/short-links";
import { myLandingLink } from "@/server/catalog/landing-metrics";

type Link = Pick<MyLanding, "code" | "whatsapp">;
type Row = { id: string; name: string; tipo: string; available: boolean; estado: string; assignedUserId: string | null };

/** Enlaces de quienes siguen en el equipo; a quien le falte el suyo se le crea. */
async function advisorLinks(organizationId: string, userIds: string[]): Promise<Map<string, Link>> {
  if (!userIds.length) return new Map();
  const M = schema.member;
  const A = schema.landingAdvisor;
  const rows = await getDb().select({ userId: M.userId, code: A.code, whatsapp: A.whatsapp }).from(M)
    .leftJoin(A, and(eq(A.organizationId, M.organizationId), eq(A.userId, M.userId)))
    .where(scoped(M.organizationId, organizationId, inArray(M.userId, userIds)));
  return new Map(await Promise.all(rows.map(async (row): Promise<[string, Link]> =>
    [row.userId, row.code === null ? await myLandingLink(organizationId, row.userId) : { code: row.code, whatsapp: row.whatsapp ?? "" }])));
}

/**
 * Página pública de cada propiedad, con el enlace de su asesor asignado. Una sin
 * asesor lleva el de `fallbackUserId` (el asesor que la está viendo), si se da.
 */
export async function propertyPages(organizationId: string, products: Row[], fallbackUserId: string | null): Promise<Record<string, PropertyPage>> {
  const properties = products.filter((product) => product.tipo === "inmueble");
  if (!properties.length) return {};
  const [landing, mode] = await Promise.all([getInventoryLanding(organizationId), getInventoryMode(organizationId)]);
  if (!landingTypes(mode).includes("inmueble")) return {};
  const owner = (product: Row) => product.assignedUserId ?? fallbackUserId;
  const ids = [...new Set(properties.map(owner).filter((id): id is string => id !== null))];
  const published = landing.enabled ? properties.filter((product) => product.available && !LANDING_HIDDEN_STATES.includes(product.estado)) : [];
  const shorts = await itemShortPaths(organizationId, published.map((product) => ({ id: product.id, title: product.name })));
  const links = landing.enabled ? await advisorLinks(organizationId, ids) : new Map<string, Link>();
  const origin = getEnv().APP_BASE_URL;
  return Object.fromEntries(properties.map((product) =>
    [product.id, propertyPage({ landing, origin, short: shorts.get(product.id) ?? "/", product, assigned: product.assignedUserId !== null, advisor: links.get(owner(product) ?? "") ?? null })]));
}
