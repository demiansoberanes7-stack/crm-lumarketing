import { publicMessage } from "@/lib/public-error";
import { z } from "zod";
import { apiError, parseBody, withPermission, requireAdvisorSettingsModule } from "@/lib/api";
import { advisorPortalSlug, normalizeWebsiteOrigin, normalizeWhatsappNumber } from "@/lib/advisor-portal";
import { listProjectMembers, validateProjectMember } from "@/server/projects/members";
import { ensureAdvisorPortalSchema } from "@/server/advisor-portal/schema";
import { getAdvisorPortal, listAdvisorPortals, saveAdvisorPortal, updateAdvisorWebLink } from "@/server/advisor-portal/service";

export const dynamic = "force-dynamic";

const portalSchema = z.object({
  userId: z.string().min(1).max(255),
  slug: z.string().min(1).max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  enabled: z.boolean(),
  headline: z.string().trim().min(1).max(120),
  subtitle: z.string().trim().max(240),
  description: z.string().trim().max(1200),
  photoPath: z.string().regex(/^advisor\/(?:[a-f0-9]{16}\/)?photo-advisor-[A-Za-z0-9_-]+\.(?:jpg|png|webp)$/).nullable(),
  logoPath: z.string().regex(/^logo-advisor-[A-Za-z0-9_-]+\.(?:jpg|png)$/).nullable(),
  websiteOrigin: z.string().trim().max(255),
  whatsappNumber: z.string().max(24),
  whatsappMessage: z.string().trim().min(1).max(300),
  displayName: z.string().trim().max(120).nullable().default(null),
  roleTitle: z.string().trim().max(120).nullable().default(null),
  publicEmail: z.union([z.email(), z.literal("")]).nullable().default(null),
  phone: z.string().trim().max(64).nullable().default(null),
  bio: z.string().trim().max(2000).nullable().default(null),
  showProperties: z.boolean(),
  showProducts: z.boolean(),
});

export const GET = withPermission("settings:access", async (session) => {
  const blocked = await requireAdvisorSettingsModule(session, "/settings/portales");
  if (blocked) return blocked;
  await ensureAdvisorPortalSchema();
  const [members, portals] = await Promise.all([
    listProjectMembers(session.organizationId),
    listAdvisorPortals(session.organizationId),
  ]);
  const byUser = new Map(portals.map((portal) => [portal.userId, portal]));
  const visibleMembers = session.role === "member"
    ? members.filter((member) => member.userId === session.userId)
    : members;
  return Response.json({ members: visibleMembers.map((member) => ({
    ...member,
    portal: (() => {
      const portal = byUser.get(member.userId);
      if (!portal) return null;
      const { webLinkTokenHash, ...safePortal } = portal;
      return { ...safePortal, websiteOrigin: portal.websiteOrigin ?? "", webLinkConfigured: Boolean(webLinkTokenHash) };
    })(),
  })) });
});

export const PUT = withPermission("settings:access", async (session, req: Request) => {
  const blocked = await requireAdvisorSettingsModule(session, "/settings/portales");
  if (blocked) return blocked;
  await ensureAdvisorPortalSchema();
  const body = await parseBody(req, portalSchema);
  if (!body.ok) return body.response;
  if (session.role === "member" && body.data.userId !== session.userId) {
    return apiError(403, "forbidden", "Solo puedes publicar tu propia web.");
  }
  let websiteOrigin = "";
  try {
    websiteOrigin = body.data.websiteOrigin ? normalizeWebsiteOrigin(body.data.websiteOrigin) : "";
  } catch (error) {
    return Response.json({ error: { code: "invalid_site", message: publicMessage(error, "Dominio web no válido.") } }, { status: 422 });
  }
  try {
    await validateProjectMember(session.organizationId, body.data.userId);
    const previousPortal = await getAdvisorPortal(session.organizationId, body.data.userId);
    await saveAdvisorPortal(session.organizationId, {
      ...body.data,
      websiteOrigin,
      slug: body.data.slug || advisorPortalSlug(body.data.userId),
      whatsappNumber: normalizeWhatsappNumber(body.data.whatsappNumber),
      visitAddress: previousPortal?.visitAddress ?? null,
      socialLinks: previousPortal?.socialLinks ?? { facebook: null, instagram: null, tiktok: null },
    });
    if (previousPortal?.webLinkTokenHash && (
      !body.data.enabled
      || previousPortal.websiteOrigin !== (websiteOrigin || null)
      || previousPortal.slug !== body.data.slug
    )) {
      await updateAdvisorWebLink(session.organizationId, body.data.userId, {
        websiteOrigin: websiteOrigin || null,
        tokenHash: null,
        tokenPrefix: null,
      });
    }
  } catch {
    return Response.json({ error: { code: "invalid_portal", message: "No se pudo guardar el catálogo. Verifica que el slug no esté asignado a otro asesor." } }, { status: 422 });
  }
  return Response.json({ ok: true });
});
