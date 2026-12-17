import { z } from "zod";
import { parseBody, withPermission } from "@/lib/api";
import { advisorPortalSlug, normalizeWhatsappNumber } from "@/lib/advisor-portal";
import { listProjectMembers, validateProjectMember } from "@/server/projects/members";
import { ensureAdvisorPortalSchema } from "@/server/advisor-portal/schema";
import { listAdvisorPortals, saveAdvisorPortal } from "@/server/advisor-portal/service";

export const dynamic = "force-dynamic";

const portalSchema = z.object({
  userId: z.string().min(1).max(255),
  slug: z.string().min(1).max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  enabled: z.boolean(),
  headline: z.string().trim().min(1).max(120),
  subtitle: z.string().trim().max(240),
  description: z.string().trim().max(1200),
  photoPath: z.string().regex(/^advisor\/photo-advisor-[A-Za-z0-9_-]+\.(?:jpg|png|webp)$/).nullable(),
  logoPath: z.string().regex(/^logo-advisor-[A-Za-z0-9_-]+\.(?:jpg|png)$/).nullable(),
  whatsappNumber: z.string().max(24),
  whatsappMessage: z.string().trim().min(1).max(300),
  showProperties: z.boolean(),
  showProducts: z.boolean(),
}).refine((value) => !value.enabled || normalizeWhatsappNumber(value.whatsappNumber).length >= 10, {
  message: "Configura un WhatsApp válido antes de publicar el catálogo.",
  path: ["whatsappNumber"],
});

export const GET = withPermission("settings:access", async (session) => {
  await ensureAdvisorPortalSchema();
  const [members, portals] = await Promise.all([
    listProjectMembers(session.organizationId),
    listAdvisorPortals(session.organizationId),
  ]);
  const byUser = new Map(portals.map((portal) => [portal.userId, portal]));
  return Response.json({ members: members.map((member) => ({
    ...member,
    portal: byUser.get(member.userId) ?? null,
  })) });
});

export const PUT = withPermission("settings:access", async (session, req: Request) => {
  await ensureAdvisorPortalSchema();
  const body = await parseBody(req, portalSchema);
  if (!body.ok) return body.response;
  try {
    await validateProjectMember(session.organizationId, body.data.userId);
    await saveAdvisorPortal(session.organizationId, {
      ...body.data,
      slug: body.data.slug || advisorPortalSlug(body.data.userId),
      whatsappNumber: normalizeWhatsappNumber(body.data.whatsappNumber),
    });
  } catch {
    return Response.json({ error: { code: "invalid_portal", message: "No se pudo guardar el catálogo. Verifica que el slug no esté asignado a otro asesor." } }, { status: 422 });
  }
  return Response.json({ ok: true });
});
