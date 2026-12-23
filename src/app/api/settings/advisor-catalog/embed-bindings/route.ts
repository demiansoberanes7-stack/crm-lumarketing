import { publicMessage } from "@/lib/public-error";
import { z } from "zod";
import { getEnv } from "@/lib/env";
import { apiError, parseBody, withPermission, requireAdvisorSettingsModule } from "@/lib/api";
import { advisorPortalPath, normalizeWebsiteOrigin } from "@/lib/advisor-portal";
import { ensureAdvisorPortalSchema } from "@/server/advisor-portal/schema";
import { getAdvisorPortal, updateAdvisorWebLink } from "@/server/advisor-portal/service";
import { createWebLinkCode, webLinkCodeHash } from "@/server/advisor-portal/web-link";
import { normalizeTargetPageUrl } from "@/lib/advisor-catalog";
import { ensureAdvisorCatalogSchema } from "@/server/advisor-catalog/schema";
import { notifyCatalogPublished } from "@/server/advisor-catalog/events";
import {
  getCatalogConfigByUser,
  recordPublicationEvent,
  revokeBindings,
  saveBinding,
} from "@/server/advisor-catalog/service";

export const dynamic = "force-dynamic";

const createSchema = z.object({
  userId: z.string().min(1).max(255),
  allowedOrigins: z.array(z.string().min(1).max(255)).min(1).max(10),
  targetPageUrl: z.string().trim().max(2048).optional(),
  pathnameStrict: z.boolean().default(false),
  expiresAt: z.string().datetime().nullable().optional(),
});
const revokeSchema = z.object({ userId: z.string().min(1).max(255) });

function escapeHtmlAttribute(value: string): string {
  const entities: Record<string, string> = {
    "&": "&amp;", "\"": "&quot;", "'": "&#39;", "<": "&lt;", ">": "&gt;",
  };
  return value.replace(/[&"'<>]/g, (character) => entities[character]!);
}

const noStore = { "Cache-Control": "no-store" };

export const POST = withPermission("settings:access", async (session, req: Request) => {
  const blocked = await requireAdvisorSettingsModule(session, "/settings/portales");
  if (blocked) return blocked;
  await Promise.all([ensureAdvisorPortalSchema(), ensureAdvisorCatalogSchema()]);
  const body = await parseBody(req, createSchema);
  if (!body.ok) return body.response;
  const data = body.data;
  if (session.role === "member" && data.userId !== session.userId) return apiError(403, "forbidden", "Solo puedes vincular tu propia web.");

  let allowedOrigins: string[];
  try {
    allowedOrigins = [...new Set(data.allowedOrigins.map((origin) => normalizeWebsiteOrigin(origin)))];
  } catch (error) {
    return apiError(422, "invalid_site", publicMessage(error, "Dominio web no válido."));
  }

  let targetPageUrl: string | null = null;
  if (data.targetPageUrl?.trim()) {
    try {
      targetPageUrl = normalizeTargetPageUrl(data.targetPageUrl);
    } catch (error) {
      return apiError(422, "invalid_target_page_url", publicMessage(error, "URL destino no válida."));
    }
    if (!allowedOrigins.includes(new URL(targetPageUrl).origin)) {
      return apiError(422, "invalid_target_origin", "La URL destino debe estar en un origen autorizado.");
    }
  }

  const [portal, config] = await Promise.all([
    getAdvisorPortal(session.organizationId, data.userId),
    getCatalogConfigByUser(session.organizationId, data.userId),
  ]);
  if (!portal?.enabled || !config || config.status !== "published") {
    return apiError(409, "catalog_not_published", "Guarda y publica el catálogo del asesor antes de generar el vínculo.");
  }
  if (portal.whatsappNumber.replace(/\D/g, "").length < 10) {
    return apiError(422, "whatsapp_required", "Configura un WhatsApp válido para publicar el catálogo.");
  }

  const code = createWebLinkCode();
  const tokenPrefix = code.slice(0, 16);
  await saveBinding(session.organizationId, config.id, {
    tokenHash: webLinkCodeHash(code),
    tokenPrefix,
    allowedOrigins,
    targetPageUrl,
    pathnameStrict: data.pathnameStrict,
    expiresAt: data.expiresAt ? new Date(data.expiresAt) : null,
  });
  // Compatibilidad con el vínculo anterior guardado en advisor_portal.
  await updateAdvisorWebLink(session.organizationId, portal.userId, {
    websiteOrigin: allowedOrigins[0] ?? null,
    tokenHash: webLinkCodeHash(code),
    tokenPrefix,
  });

  const crmUrl = getEnv().APP_BASE_URL.replace(/\/$/, "");
  const embedUrl = `${crmUrl}${advisorPortalPath(session.organizationId, config.advisorSlug)}?embed=${encodeURIComponent(code)}`;
  const snippet = `<iframe src="${escapeHtmlAttribute(embedUrl)}" title="Catálogo de ${escapeHtmlAttribute(portal.headline)}" loading="lazy" referrerpolicy="origin" style="width:100%;min-height:1100px;border:0" allow="clipboard-write"></iframe>`;

  await recordPublicationEvent(session.organizationId, config.id, "embed_created", session.userId, {
    allowedOrigins,
    targetPageUrl,
    pathnameStrict: data.pathnameStrict,
  });
  notifyCatalogPublished(session.organizationId, {
    configId: config.id,
    userId: config.userId,
    slug: config.advisorSlug,
    action: "embed_created",
  });

  return Response.json({
    ok: true,
    allowedOrigins,
    targetPageUrl,
    tokenPrefix,
    embedUrl,
    snippet,
  }, { headers: noStore });
});

export const DELETE = withPermission("settings:access", async (session, req: Request) => {
  const blocked = await requireAdvisorSettingsModule(session, "/settings/portales");
  if (blocked) return blocked;
  await Promise.all([ensureAdvisorPortalSchema(), ensureAdvisorCatalogSchema()]);
  const body = await parseBody(req, revokeSchema);
  if (!body.ok) return body.response;
  if (session.role === "member" && body.data.userId !== session.userId) return apiError(403, "forbidden", "Solo puedes revocar tu propio vínculo.");
  const config = await getCatalogConfigByUser(session.organizationId, body.data.userId);
  if (config) {
    await revokeBindings(session.organizationId, config.id);
    await recordPublicationEvent(session.organizationId, config.id, "embed_revoked", session.userId, {});
    notifyCatalogPublished(session.organizationId, {
      configId: config.id,
      userId: config.userId,
      slug: config.advisorSlug,
      action: "embed_revoked",
    });
  }
  await updateAdvisorWebLink(session.organizationId, body.data.userId, { websiteOrigin: null, tokenHash: null, tokenPrefix: null });
  return Response.json({ ok: true }, { headers: noStore });
});
