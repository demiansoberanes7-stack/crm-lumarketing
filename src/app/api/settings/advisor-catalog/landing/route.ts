import { z } from "zod";
import { apiError, parseBody, withPermission, requireAdvisorSettingsModule } from "@/lib/api";
import { landingAssignmentSchema } from "@/lib/advisor-catalog";
import { ensureAdvisorCatalogSchema } from "@/server/advisor-catalog/schema";
import { notifyCatalogPublished } from "@/server/advisor-catalog/events";
import { publishedSlugTaken } from "@/server/advisor-catalog/published-slug";
import {
  deactivateAssignment,
  getCatalogConfigById,
  getTheme,
  recordPublicationEvent,
  saveAssignment,
} from "@/server/advisor-catalog/service";

export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };
const revokeSchema = z.object({ configId: z.string().min(1).max(255) });

export const PUT = withPermission("settings:access", async (session, req: Request) => {
  const blocked = await requireAdvisorSettingsModule(session, "/settings/portales");
  if (blocked) return blocked;
  await ensureAdvisorCatalogSchema();
  const body = await parseBody(req, landingAssignmentSchema);
  if (!body.ok) return body.response;
  const data = body.data;

  const rows = await getTheme(session.organizationId, data.themeId);
  if (!rows || rows.status !== "published") {
    return apiError(404, "theme_not_found", "El tema no existe o no está publicado.");
  }
  const config = await getCatalogConfigById(session.organizationId, data.configId);
  if (!config) return apiError(404, "catalog_not_found", "El catálogo del asesor no existe.");
  if (session.role === "member" && config.userId !== session.userId) return apiError(403, "forbidden", "Solo puedes publicar tu propia web.");
  if (data.isActive && data.publishedUrlSlug && await publishedSlugTaken(data.publishedUrlSlug, { organizationId: session.organizationId, configId: config.id, userId: config.userId })) {
    return apiError(409, "slug_taken", "Esa dirección ya la usa otra web o un enlace compartido.");
  }
  const id = await saveAssignment(session.organizationId, {
    configId: data.configId,
    themeId: data.themeId,
    themeVersion: rows.version,
    customOverrides: data.customOverrides,
    publishedUrlSlug: data.publishedUrlSlug,
    isActive: data.isActive,
    actorUserId: session.userId,
  });
  await recordPublicationEvent(session.organizationId, data.configId, data.isActive ? "landing_assigned" : "landing_revoked", session.userId, {
    themeId: data.themeId,
    publishedUrlSlug: data.publishedUrlSlug,
  });
  notifyCatalogPublished(session.organizationId, {
    configId: data.configId,
    userId: config.userId,
    slug: config.advisorSlug,
    action: data.isActive ? "landing_assigned" : "landing_revoked",
  });
  return Response.json({ ok: true, assignmentId: id }, { headers: noStore });
});

export const DELETE = withPermission("settings:access", async (session, req: Request) => {
  const blocked = await requireAdvisorSettingsModule(session, "/settings/portales");
  if (blocked) return blocked;
  await ensureAdvisorCatalogSchema();
  const body = await parseBody(req, revokeSchema);
  if (!body.ok) return body.response;
  const config = await getCatalogConfigById(session.organizationId, body.data.configId);
  if (!config) return apiError(404, "catalog_not_found", "El catálogo del asesor no existe.");
  if (session.role === "member" && config.userId !== session.userId) return apiError(403, "forbidden", "Solo puedes revocar tu propia web.");
  await deactivateAssignment(session.organizationId, body.data.configId);
  const id = body.data.configId;
  await recordPublicationEvent(session.organizationId, body.data.configId, "landing_revoked", session.userId, {});
  notifyCatalogPublished(session.organizationId, {
    configId: body.data.configId,
    userId: config.userId,
    slug: config.advisorSlug,
    action: "landing_revoked",
  });
  return Response.json({ ok: true, assignmentId: id }, { headers: noStore });
});
