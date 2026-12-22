import { z } from "zod";
import { apiError, parseBody, withPermission, requireAdvisorSettingsModule } from "@/lib/api";
import { advisorPortalSlug, normalizeWhatsappNumber } from "@/lib/advisor-portal";
import { ensureAdvisorPortalSchema } from "@/server/advisor-portal/schema";
import { getAdvisorPortal, listAdvisorPortals, saveAdvisorPortal, updateAdvisorWebLink } from "@/server/advisor-portal/service";
import { listProjectMembers, validateProjectMember } from "@/server/projects/members";
import { catalogConfigSchema } from "@/lib/advisor-catalog";
import { ensureAdvisorCatalogSchema } from "@/server/advisor-catalog/schema";
import { notifyCatalogPublished } from "@/server/advisor-catalog/events";
import {
  getActiveBinding,
  getAssignment,
  getCatalogConfigByUser,
  recordPublicationEvent,
  saveCatalogConfig,
} from "@/server/advisor-catalog/service";

export const dynamic = "force-dynamic";

const bodySchema = catalogConfigSchema.extend({
  headline: z.string().trim().min(1).max(120),
  subtitle: z.string().trim().max(240).default(""),
  description: z.string().trim().max(1200).default(""),
  whatsappNumber: z.string().max(24).default(""),
  whatsappMessage: z.string().trim().min(1).max(300).default("Hola, me interesa {producto} ({codigo})."),
  displayName: z.string().trim().max(120).nullable().default(null),
  roleTitle: z.string().trim().max(120).nullable().default(null),
  publicEmail: z.union([z.email(), z.literal("")]).nullable().default(null),
  phone: z.string().trim().max(64).nullable().default(null),
  bio: z.string().trim().max(2000).nullable().default(null),
  visitAddress: z.string().trim().max(255).nullable().default(null),
  socialLinks: z.object({
    facebook: z.string().trim().max(500).default("").refine((value) => !value || /^https?:\/\//i.test(value), "Usa un enlace HTTP(S) para Facebook."),
    instagram: z.string().trim().max(500).default("").refine((value) => !value || /^https?:\/\//i.test(value), "Usa un enlace HTTP(S) para Instagram."),
    tiktok: z.string().trim().max(500).default("").refine((value) => !value || /^https?:\/\//i.test(value), "Usa un enlace HTTP(S) para TikTok."),
  }).default({ facebook: "", instagram: "", tiktok: "" }),
  showProperties: z.boolean().default(true),
  showProducts: z.boolean().default(false),
  photoPath: z.string().regex(/^advisor\/(?:[a-f0-9]{16}\/)?photo-advisor-[A-Za-z0-9_-]+\.(?:jpg|png|webp)$/).nullable().default(null),
  logoPath: z.string().regex(/^logo-advisor-[A-Za-z0-9_-]+\.(?:jpg|png)$/).nullable().default(null),
});

const noStore = { "Cache-Control": "no-store" };

export const GET = withPermission("settings:access", async (session) => {
  const blocked = await requireAdvisorSettingsModule(session, "/settings/portales");
  if (blocked) return blocked;
  await Promise.all([ensureAdvisorPortalSchema(), ensureAdvisorCatalogSchema()]);
  const [members, portals] = await Promise.all([
    listProjectMembers(session.organizationId),
    listAdvisorPortals(session.organizationId),
  ]);
  const portalByUser = new Map(portals.map((portal) => [portal.userId, portal]));
  const visibleMembers = session.role === "member"
    ? members.filter((member) => member.userId === session.userId)
    : members;
  const items = await Promise.all(visibleMembers.map(async (member) => {
    const [config, binding, assignment] = await Promise.all([
      getCatalogConfigByUser(session.organizationId, member.userId),
      (async () => {
        const config = await getCatalogConfigByUser(session.organizationId, member.userId);
        return config ? getActiveBinding(session.organizationId, config.id) : null;
      })(),
      (async () => {
        const config = await getCatalogConfigByUser(session.organizationId, member.userId);
        return config ? getAssignment(session.organizationId, config.id) : null;
      })(),
    ]);
    const portal = portalByUser.get(member.userId);
    return {
      ...member,
      portal: portal ? {
        ...portal,
        webLinkTokenHash: undefined,
        photoUrl: portal.photoPath ? `/api/media/public/${session.organizationId}/${portal.photoPath}` : null,
        logoUrl: portal.logoPath ? `/api/media/public/${session.organizationId}/${portal.logoPath}` : null,
      } : null,
      config: config ? { ...config } : null,
      binding: binding ? {
        id: binding.id,
        tokenPrefix: binding.tokenPrefix,
        allowedOrigins: binding.allowedOrigins,
        targetPageUrl: binding.targetPageUrl,
        pathnameStrict: binding.pathnameStrict,
        status: binding.status,
        expiresAt: binding.expiresAt,
      } : null,
      assignment: assignment ? {
        themeId: assignment.themeId,
        themeVersion: assignment.themeVersion,
        customOverrides: assignment.customOverrides,
        publishedUrlSlug: assignment.publishedUrlSlug,
        isActive: assignment.isActive,
      } : null,
    };
  }));
  return Response.json({ members: items }, { headers: noStore });
});

export const PUT = withPermission("settings:access", async (session, req: Request) => {
  const blocked = await requireAdvisorSettingsModule(session, "/settings/portales");
  if (blocked) return blocked;
  await Promise.all([ensureAdvisorPortalSchema(), ensureAdvisorCatalogSchema()]);
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  const data = body.data;
  if (session.role === "member" && data.userId !== session.userId) {
    return apiError(403, "forbidden", "Solo puedes publicar tu propio catálogo.");
  }
  try {
    await validateProjectMember(session.organizationId, data.userId);
  } catch {
    return apiError(422, "invalid_member", "El asesor debe pertenecer a este negocio.");
  }
  try {
    const previousPortal = await getAdvisorPortal(session.organizationId, data.userId);
    await saveAdvisorPortal(session.organizationId, {
      userId: data.userId,
      slug: advisorPortalSlug(data.advisorSlug),
      enabled: data.status === "published",
      headline: data.headline,
      subtitle: data.subtitle,
      description: data.description,
      photoPath: data.photoPath,
      logoPath: data.logoPath,
      websiteOrigin: previousPortal?.websiteOrigin ?? "",
      whatsappNumber: normalizeWhatsappNumber(data.whatsappNumber),
      whatsappMessage: data.whatsappMessage,
      displayName: data.displayName,
      roleTitle: data.roleTitle,
      publicEmail: data.publicEmail || null,
      phone: data.phone,
      bio: data.bio,
      visitAddress: data.visitAddress,
      socialLinks: {
        facebook: data.socialLinks.facebook || null,
        instagram: data.socialLinks.instagram || null,
        tiktok: data.socialLinks.tiktok || null,
      },
      showProperties: data.showProperties,
      showProducts: data.showProducts,
    });
    const { id, version } = await saveCatalogConfig(session.organizationId, {
      userId: data.userId,
      advisorSlug: advisorPortalSlug(data.advisorSlug),
      visibilityMode: data.visibilityMode,
      selectionMode: data.selectionMode,
      includedPropertyIds: data.includedPropertyIds,
      excludedPropertyIds: data.excludedPropertyIds,
      featuredPropertyIds: data.featuredPropertyIds,
      manualOrder: data.manualOrder,
      status: data.status,
      actorUserId: session.userId,
    });
    if (previousPortal?.webLinkTokenHash && (data.status !== "published" || previousPortal.slug !== advisorPortalSlug(data.advisorSlug))) {
      await updateAdvisorWebLink(session.organizationId, data.userId, { websiteOrigin: null, tokenHash: null, tokenPrefix: null });
    }
    await recordPublicationEvent(session.organizationId, id, "config_saved", session.userId, { version, status: data.status });
    notifyCatalogPublished(session.organizationId, {
      configId: id,
      userId: data.userId,
      slug: advisorPortalSlug(data.advisorSlug),
      action: "config_saved",
    });
    return Response.json({ ok: true, configId: id, version }, { headers: noStore });
  } catch {
    return apiError(422, "invalid_portal", "No se pudo guardar el catálogo. Verifica que la URL corta no esté asignada a otro asesor.");
  }
});
