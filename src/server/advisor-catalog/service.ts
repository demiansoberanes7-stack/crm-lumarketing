import { desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import type { AdvisorCatalogConfigInput } from "@/lib/advisor-catalog";

export async function getCatalogConfigByUser(organizationId: string, userId: string) {
  const rows = await getDb().select().from(schema.advisorCatalogConfig)
    .where(scoped(schema.advisorCatalogConfig.organizationId, organizationId, eq(schema.advisorCatalogConfig.userId, userId)))
    .limit(1);
  return rows[0] ?? null;
}

export async function getOrganizationBySlug(slug: string) {
  const rows = await getDb().select({ id: schema.organization.id, slug: schema.organization.slug })
    .from(schema.organization)
    .where(eq(schema.organization.slug, slug))
    .limit(1);
  return rows[0] ?? null;
}

export async function getOrganizationPublicSlug(organizationId: string) {
  const rows = await getDb().select({ slug: schema.organization.slug })
    .from(schema.organization)
    .where(eq(schema.organization.id, organizationId))
    .limit(1);
  return rows[0]?.slug ?? null;
}

export async function getCatalogConfigById(organizationId: string, configId: string) {
  const rows = await getDb().select().from(schema.advisorCatalogConfig)
    .where(scoped(schema.advisorCatalogConfig.organizationId, organizationId, eq(schema.advisorCatalogConfig.id, configId)))
    .limit(1);
  return rows[0] ?? null;
}

export async function getCatalogConfigBySlug(organizationId: string, advisorSlug: string) {
  const rows = await getDb().select().from(schema.advisorCatalogConfig)
    .where(scoped(schema.advisorCatalogConfig.organizationId, organizationId, eq(schema.advisorCatalogConfig.advisorSlug, advisorSlug)))
    .limit(1);
  return rows[0] ?? null;
}

export type SaveCatalogConfigInput = AdvisorCatalogConfigInput & { actorUserId?: string };

export async function saveCatalogConfig(organizationId: string, input: SaveCatalogConfigInput) {
  const current = await getCatalogConfigByUser(organizationId, input.userId);
  const version = current && (
    current.visibilityMode !== input.visibilityMode
    || current.selectionMode !== input.selectionMode
    || current.status !== input.status
    || JSON.stringify(current.includedPropertyIds) !== JSON.stringify(input.includedPropertyIds)
    || JSON.stringify(current.excludedPropertyIds) !== JSON.stringify(input.excludedPropertyIds)
    || JSON.stringify(current.featuredPropertyIds) !== JSON.stringify(input.featuredPropertyIds)
    || JSON.stringify(current.manualOrder) !== JSON.stringify(input.manualOrder)
  ) ? current.configVersion + 1 : (current?.configVersion ?? 1);
  const id = current?.id ?? newId("advisorCatalogConfig");
  await getDb().insert(schema.advisorCatalogConfig).values({
    id,
    organizationId,
    userId: input.userId,
    advisorSlug: input.advisorSlug,
    visibilityMode: input.visibilityMode,
    selectionMode: input.selectionMode,
    includedPropertyIds: input.includedPropertyIds,
    excludedPropertyIds: input.excludedPropertyIds,
    featuredPropertyIds: input.featuredPropertyIds,
    manualOrder: input.manualOrder,
    configVersion: version,
    status: input.status,
    createdBy: input.actorUserId ?? null,
    updatedAt: new Date(),
  }).onConflictDoUpdate({
    target: [schema.advisorCatalogConfig.organizationId, schema.advisorCatalogConfig.userId],
    set: {
      advisorSlug: input.advisorSlug,
      visibilityMode: input.visibilityMode,
      selectionMode: input.selectionMode,
      includedPropertyIds: input.includedPropertyIds,
      excludedPropertyIds: input.excludedPropertyIds,
      featuredPropertyIds: input.featuredPropertyIds,
      manualOrder: input.manualOrder,
      configVersion: version,
      status: input.status,
      updatedAt: new Date(),
    },
  });
  return { id, version };
}

export async function recordPublicationEvent(
  organizationId: string,
  configId: string,
  action: string,
  actorUserId: string | null,
  metadata: Record<string, unknown> = {}
) {
  await getDb().insert(schema.advisorCatalogPublicationEvent).values({
    id: newId("advisorCatalogPublicationEvent"),
    organizationId,
    configId,
    action,
    actorUserId,
    metadata,
  });
}

export async function getActiveBinding(organizationId: string, configId: string) {
  const rows = await getDb().select().from(schema.catalogEmbedBinding)
    .where(scoped(
      schema.catalogEmbedBinding.organizationId,
      organizationId,
      eq(schema.catalogEmbedBinding.configId, configId),
      eq(schema.catalogEmbedBinding.status, "active")
    ))
    .limit(1);
  return rows[0] ?? null;
}

export async function getBindingByTokenHash(tokenHash: string) {
  const rows = await getDb().select().from(schema.catalogEmbedBinding)
    .where(eq(schema.catalogEmbedBinding.tokenHash, tokenHash))
    .limit(1);
  return rows[0] ?? null;
}

export type SaveBindingInput = {
  tokenHash: string;
  tokenPrefix: string;
  allowedOrigins: string[];
  targetPageUrl: string | null;
  pathnameStrict: boolean;
  expiresAt: Date | null;
};

export async function saveBinding(organizationId: string, configId: string, input: SaveBindingInput) {
  const current = await getActiveBinding(organizationId, configId);
  if (current) {
    await getDb().update(schema.catalogEmbedBinding).set({
      ...input,
      status: "active",
      updatedAt: new Date(),
    }).where(scoped(
      schema.catalogEmbedBinding.organizationId,
      organizationId,
      eq(schema.catalogEmbedBinding.id, current.id)
    ));
    return current.id;
  }
  const id = newId("catalogEmbedBinding");
  await getDb().insert(schema.catalogEmbedBinding).values({
    id,
    organizationId,
    configId,
    ...input,
  });
  return id;
}

export async function revokeBindings(organizationId: string, configId: string) {
  await getDb().update(schema.catalogEmbedBinding).set({ status: "revoked", updatedAt: new Date() })
    .where(scoped(
      schema.catalogEmbedBinding.organizationId,
      organizationId,
      eq(schema.catalogEmbedBinding.configId, configId)
    ));
}

export async function markBindingVerified(organizationId: string, bindingId: string) {
  await getDb().update(schema.catalogEmbedBinding).set({ lastVerifiedAt: new Date() })
    .where(scoped(schema.catalogEmbedBinding.organizationId, organizationId, eq(schema.catalogEmbedBinding.id, bindingId)));
}

export async function saveTheme(
  organizationId: string,
  input: { themeKey: string; version: number; manifest: Record<string, unknown>; sourceFolderRef: string; actorUserId?: string }
) {
  const id = newId("landingTheme");
  await getDb().insert(schema.landingTheme).values({
    id,
    organizationId,
    themeKey: input.themeKey,
    version: input.version,
    manifest: input.manifest,
    sourceFolderRef: input.sourceFolderRef,
    status: "published",
    publishedAt: new Date(),
    createdBy: input.actorUserId ?? null,
  });
  return { id, version: input.version };
}

export async function listThemes(organizationId: string, themeKey?: string) {
  return getDb().select().from(schema.landingTheme)
    .where(scoped(
      schema.landingTheme.organizationId,
      organizationId,
      themeKey ? eq(schema.landingTheme.themeKey, themeKey) : undefined
    ))
    .orderBy(desc(schema.landingTheme.version))
    .limit(50);
}

export async function getTheme(organizationId: string, themeId: string) {
  const rows = await getDb().select().from(schema.landingTheme)
    .where(scoped(schema.landingTheme.organizationId, organizationId, eq(schema.landingTheme.id, themeId)))
    .limit(1);
  return rows[0] ?? null;
}

export async function getAssignment(organizationId: string, configId: string) {
  const rows = await getDb().select().from(schema.advisorLandingAssignment)
    .where(scoped(
      schema.advisorLandingAssignment.organizationId,
      organizationId,
      eq(schema.advisorLandingAssignment.configId, configId),
      eq(schema.advisorLandingAssignment.isActive, true)
    ))
    .limit(1);
  return rows[0] ?? null;
}

export async function getAssignmentBySlug(organizationId: string, slug: string) {
  const rows = await getDb().select().from(schema.advisorLandingAssignment)
    .where(scoped(
      schema.advisorLandingAssignment.organizationId,
      organizationId,
      eq(schema.advisorLandingAssignment.publishedUrlSlug, slug),
      eq(schema.advisorLandingAssignment.isActive, true)
    ))
    .limit(1);
  return rows[0] ?? null;
}

export async function deactivateAssignment(organizationId: string, configId: string) {
  await getDb().update(schema.advisorLandingAssignment).set({
    isActive: false,
    publishedUrlSlug: null,
    updatedAt: new Date(),
  }).where(scoped(
    schema.advisorLandingAssignment.organizationId,
    organizationId,
    eq(schema.advisorLandingAssignment.configId, configId)
  ));
}

export async function saveAssignment(
  organizationId: string,
  input: {
    configId: string;
    themeId: string;
    themeVersion: number;
    customOverrides: Record<string, unknown>;
    publishedUrlSlug: string | null;
    isActive: boolean;
    actorUserId?: string;
  }
) {
  const current = await getAssignment(organizationId, input.configId);
  const id = current?.id ?? newId("advisorLandingAssignment");
  await getDb().insert(schema.advisorLandingAssignment).values({
    id,
    organizationId,
    ...input,
    assignedBy: input.actorUserId ?? null,
    assignedAt: new Date(),
    updatedAt: new Date(),
  }).onConflictDoUpdate({
    target: [schema.advisorLandingAssignment.organizationId, schema.advisorLandingAssignment.configId],
    set: {
      themeId: input.themeId,
      themeVersion: input.themeVersion,
      customOverrides: input.customOverrides,
      publishedUrlSlug: input.publishedUrlSlug,
      isActive: input.isActive,
      assignedBy: input.actorUserId ?? null,
      assignedAt: new Date(),
      updatedAt: new Date(),
    },
  });
  return id;
}
