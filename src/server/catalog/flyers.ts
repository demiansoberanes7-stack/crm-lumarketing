import { asc, desc, eq, inArray, isNull, ne, or } from "drizzle-orm";
import type { SessionContext } from "@/lib/auth/session";
import { canManageTeam } from "@/lib/auth/team-roles";
import { advisorPortalPath } from "@/lib/advisor-portal";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import {
  displayPhone, flyerEditsSchema, flyerStyleSchema, FLYER_LIMITS, shorten,
  type FlyerSetup, type FlyerStyle, type FlyerTemplate, type SavedFlyer,
} from "@/lib/flyer/model";
import { ensureAdvisorPortalSchema } from "@/server/advisor-portal/schema";
import { listAdvisorPortals } from "@/server/advisor-portal/service";
import { getBranding } from "@/server/branding";
import { getBusinessSettings } from "@/server/business-settings";
import { businessFlyerLogo } from "@/server/flyers/logo";
import { resolveMediaFile } from "@/server/media-path";
import { listProjectMembers } from "@/server/projects/members";

const DEFAULT_ACCENT = "#f59e0b";

/** Un asesor ve sus propiedades y las que no tienen responsable; administración, todas. */
function visibleProducts(session: SessionContext) {
  return canManageTeam(session.role)
    ? undefined
    : or(eq(schema.catalogProduct.assignedUserId, session.userId), isNull(schema.catalogProduct.assignedUserId));
}

/** ¿Existen todas y la persona puede verlas? */
export async function canUseProducts(session: SessionContext, productIds: string[]): Promise<boolean> {
  const ids = [...new Set(productIds)];
  const rows = await getDb().select({ id: schema.catalogProduct.id }).from(schema.catalogProduct)
    .where(scoped(schema.catalogProduct.organizationId, session.organizationId, inArray(schema.catalogProduct.id, ids), visibleProducts(session)));
  return rows.length === ids.length;
}

function toTemplate(row: typeof schema.flyerTemplate.$inferSelect, session: SessionContext, base: FlyerStyle): FlyerTemplate {
  return {
    id: row.id,
    name: row.name,
    style: { ...base, ...flyerStyleSchema.partial().catch({}).parse(row.style) },
    isDefault: row.isDefault,
    canEdit: canManageTeam(session.role) || row.createdBy === session.userId,
  };
}

export async function getFlyerSetup(session: SessionContext, origin: string): Promise<FlyerSetup> {
  await ensureAdvisorPortalSchema();
  const { organizationId } = session;
  const [business, branding, members, portals, templates, saved, businessLogo] = await Promise.all([
    getBusinessSettings(organizationId),
    getBranding(organizationId),
    listProjectMembers(organizationId),
    listAdvisorPortals(organizationId),
    getDb().select().from(schema.flyerTemplate)
      .where(scoped(schema.flyerTemplate.organizationId, organizationId))
      .orderBy(desc(schema.flyerTemplate.isDefault), asc(schema.flyerTemplate.name)),
    getDb().select({ productId: schema.productFlyer.productId, templateId: schema.productFlyer.templateId, edits: schema.productFlyer.edits })
      .from(schema.productFlyer)
      .innerJoin(schema.catalogProduct, eq(schema.catalogProduct.id, schema.productFlyer.productId))
      .where(scoped(schema.productFlyer.organizationId, organizationId, visibleProducts(session))),
    businessFlyerLogo(organizationId),
  ]);
  const design = business.fichaDesign;
  const baseStyle: FlyerStyle = {
    brand: shorten(business.companyName || branding.name, FLYER_LIMITS.brand),
    tag: shorten(design.flyerTagline, FLYER_LIMITS.tag),
    layout: "clasico",
    logo: "auto",
    c1: design.primaryColor,
    c2: DEFAULT_ACCENT,
    pl: "Precio",
    qrMode: "whatsapp",
    qrl: "",
    qrt: "Escríbenos",
  };
  const portalByUser = new Map(portals.map((portal) => [portal.userId, portal]));
  return {
    baseStyle,
    visibility: design,
    businessPhone: displayPhone(business.phone),
    businessLogo,
    templates: templates.map((row) => toTemplate(row, session, baseStyle)),
    advisors: members.map((member) => {
      const portal = portalByUser.get(member.userId);
      return {
        userId: member.userId,
        name: portal?.displayName || member.name || member.email,
        phone: portal?.whatsappNumber || portal?.phone || "",
        email: portal?.publicEmail || member.email,
        portalUrl: portal?.enabled ? `${origin}${advisorPortalPath(organizationId, portal.slug)}` : "",
      };
    }),
    saved: saved.map((row) => ({ ...row, edits: flyerEditsSchema.catch({}).parse(row.edits) })),
    canSetDefault: canManageTeam(session.role),
  };
}

export async function saveFlyers(session: SessionContext, flyers: SavedFlyer[]): Promise<void> {
  const templateIds = [...new Set(flyers.flatMap((flyer) => flyer.templateId ?? []))];
  await getDb().transaction(async (tx) => {
    const known = templateIds.length
      ? await tx.select({ id: schema.flyerTemplate.id }).from(schema.flyerTemplate)
        .where(scoped(schema.flyerTemplate.organizationId, session.organizationId, inArray(schema.flyerTemplate.id, templateIds)))
      : [];
    const valid = new Set(known.map((row) => row.id));
    for (const flyer of flyers) {
      const values = {
        // Otra persona pudo borrar la plantilla mientras se editaba: se guarda sin ella.
        templateId: flyer.templateId && valid.has(flyer.templateId) ? flyer.templateId : null,
        edits: flyer.edits,
        updatedBy: session.userId,
        updatedAt: new Date(),
      };
      await tx.insert(schema.productFlyer)
        .values({ id: newId("productFlyer"), organizationId: session.organizationId, productId: flyer.productId, ...values })
        .onConflictDoUpdate({ target: [schema.productFlyer.organizationId, schema.productFlyer.productId], set: values });
    }
  });
}

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

function clearDefault(tx: Tx, organizationId: string, exceptId: string) {
  return tx.update(schema.flyerTemplate).set({ isDefault: false })
    .where(scoped(schema.flyerTemplate.organizationId, organizationId, eq(schema.flyerTemplate.isDefault, true), ne(schema.flyerTemplate.id, exceptId)));
}

export async function createFlyerTemplate(session: SessionContext, input: { name: string; style: FlyerStyle; isDefault: boolean }): Promise<FlyerTemplate> {
  const id = newId("flyerTemplate");
  const [row] = await getDb().transaction(async (tx) => {
    if (input.isDefault) await clearDefault(tx, session.organizationId, id);
    return tx.insert(schema.flyerTemplate).values({ id, organizationId: session.organizationId, createdBy: session.userId, ...input }).returning();
  });
  return toTemplate(row!, session, input.style);
}

/** Quien la creó o administración. `null` si no existe o no le corresponde. */
function editableTemplate(session: SessionContext, id: string) {
  return scoped(schema.flyerTemplate.organizationId, session.organizationId, eq(schema.flyerTemplate.id, id),
    canManageTeam(session.role) ? undefined : eq(schema.flyerTemplate.createdBy, session.userId));
}

export async function updateFlyerTemplate(session: SessionContext, id: string, input: { name?: string; style?: FlyerStyle; isDefault?: boolean }): Promise<FlyerTemplate | null> {
  const [row] = await getDb().transaction(async (tx) => {
    // Antes de quitar la predeterminada actual, confirmar que la nueva existe.
    const [found] = await tx.select({ id: schema.flyerTemplate.id }).from(schema.flyerTemplate).where(editableTemplate(session, id)).for("update");
    if (!found) return [];
    if (input.isDefault) await clearDefault(tx, session.organizationId, id);
    return tx.update(schema.flyerTemplate).set({ ...input, updatedAt: new Date() }).where(editableTemplate(session, id)).returning();
  });
  return row ? toTemplate(row, session, row.style) : null;
}

export async function deleteFlyerTemplate(session: SessionContext, id: string): Promise<boolean> {
  const rows = await getDb().delete(schema.flyerTemplate).where(editableTemplate(session, id)).returning({ id: schema.flyerTemplate.id });
  return rows.length > 0;
}

/** Rutas en disco de las fotos de estas propiedades: la original y, de respaldo, la de la ficha. */
export async function flyerPhotoFiles(organizationId: string, productIds: string[]): Promise<Map<string, { productId: string; paths: string[] }>> {
  const rows = await getDb().select({
    id: schema.productImage.id, productId: schema.productImage.productId,
    storagePath: schema.productImage.storagePath, fichaStoragePath: schema.productImage.fichaStoragePath,
  }).from(schema.productImage)
    .where(scoped(schema.productImage.organizationId, organizationId, inArray(schema.productImage.productId, productIds)));
  return new Map(rows.map((row) => [row.id, {
    productId: row.productId,
    paths: [row.storagePath, row.fichaStoragePath].flatMap((path) => path ? resolveMediaFile(organizationId, ...path.split("/")) ?? [] : []),
  }]));
}
