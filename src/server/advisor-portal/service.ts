import { asc, eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { landingWhatsapp } from "@/lib/inventory-landing";
import type { AdvisorPortalInput } from "@/lib/advisor-portal";

export async function listAdvisorPortals(organizationId: string) {
  return getDb().select().from(schema.advisorPortal)
    .where(scoped(schema.advisorPortal.organizationId, organizationId))
    .orderBy(asc(schema.advisorPortal.slug));
}

export async function getAdvisorPortal(organizationId: string, userId: string) {
  const rows = await getDb().select().from(schema.advisorPortal)
    .where(scoped(schema.advisorPortal.organizationId, organizationId, eq(schema.advisorPortal.userId, userId)))
    .limit(1);
  return rows[0] ?? null;
}

export async function getAdvisorPortalBySlug(organizationId: string, slug: string) {
  const rows = await getDb().select().from(schema.advisorPortal)
    .where(scoped(schema.advisorPortal.organizationId, organizationId, sql`lower(${schema.advisorPortal.slug}) = ${slug.toLowerCase()}`, eq(schema.advisorPortal.enabled, true)))
    .limit(1);
  return rows[0] ?? null;
}

export async function saveAdvisorPortal(organizationId: string, input: AdvisorPortalInput) {
  const values = {
    ...input,
    id: newId("advisorPortal"),
    organizationId,
    updatedAt: new Date(),
  };
  await getDb().insert(schema.advisorPortal).values(values).onConflictDoUpdate({
    target: [schema.advisorPortal.organizationId, schema.advisorPortal.userId],
    set: {
      slug: input.slug,
      enabled: input.enabled,
      headline: input.headline,
      subtitle: input.subtitle,
      description: input.description,
      photoPath: input.photoPath,
      logoPath: input.logoPath,
      websiteOrigin: input.websiteOrigin || null,
      whatsappNumber: input.whatsappNumber,
      whatsappMessage: input.whatsappMessage,
      displayName: input.displayName || null,
      roleTitle: input.roleTitle || null,
      publicEmail: input.publicEmail || null,
      phone: input.phone || null,
      bio: input.bio || null,
      visitAddress: input.visitAddress || null,
      socialLinks: input.socialLinks,
      showProperties: input.showProperties,
      showProducts: input.showProducts,
      updatedAt: new Date(),
    },
  });
  // El mismo WhatsApp en el enlace de su inventario; vaciarlo aquí no borra el de allá.
  const whatsapp = landingWhatsapp(input.whatsappNumber);
  if (whatsapp) {
    const A = schema.landingAdvisor;
    await getDb().update(A).set({ whatsapp }).where(scoped(A.organizationId, organizationId, eq(A.userId, input.userId)));
  }
}

export async function updateAdvisorWebLink(
  organizationId: string,
  userId: string,
  input: { websiteOrigin: string | null; tokenHash: string | null; tokenPrefix: string | null }
) {
  return getDb().update(schema.advisorPortal).set({
    websiteOrigin: input.websiteOrigin,
    webLinkTokenHash: input.tokenHash,
    webLinkTokenPrefix: input.tokenPrefix,
    updatedAt: new Date(),
  }).where(scoped(
    schema.advisorPortal.organizationId,
    organizationId,
    eq(schema.advisorPortal.userId, userId)
  )).returning({ id: schema.advisorPortal.id });
}
