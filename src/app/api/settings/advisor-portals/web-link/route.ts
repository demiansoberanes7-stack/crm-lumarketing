import { publicMessage } from "@/lib/public-error";
import { z } from "zod";
import { getEnv } from "@/lib/env";
import { apiError, parseBody, withPermission, requireAdvisorSettingsModule } from "@/lib/api";
import { advisorPortalPath, normalizeWebsiteOrigin } from "@/lib/advisor-portal";
import { ensureAdvisorPortalSchema } from "@/server/advisor-portal/schema";
import { getAdvisorPortal, updateAdvisorWebLink } from "@/server/advisor-portal/service";
import { createWebLinkCode, webLinkCodeHash } from "@/server/advisor-portal/web-link";

export const dynamic = "force-dynamic";

const createSchema = z.object({ userId: z.string().min(1).max(255), websiteOrigin: z.string().min(1).max(255) });
const revokeSchema = z.object({ userId: z.string().min(1).max(255) });

function escapeHtmlAttribute(value: string): string {
  const entities: Record<string, string> = {
    "&": "&amp;", "\"": "&quot;", "'": "&#39;", "<": "&lt;", ">": "&gt;",
  };
  return value.replace(/[&"'<>]/g, (character) => entities[character]!);
}

export const POST = withPermission("settings:access", async (session, req: Request) => {
  const blocked = await requireAdvisorSettingsModule(session, "/settings/portales");
  if (blocked) return blocked;
  await ensureAdvisorPortalSchema();
  const body = await parseBody(req, createSchema);
  if (!body.ok) return body.response;
  if (session.role === "member" && body.data.userId !== session.userId) return apiError(403, "forbidden", "Solo puedes vincular tu propia web.");
  let websiteOrigin: string;
  try { websiteOrigin = normalizeWebsiteOrigin(body.data.websiteOrigin); }
  catch (error) {
    return Response.json({ error: { code: "invalid_site", message: publicMessage(error, "Dominio web no válido.") } }, { status: 422 });
  }
  const portal = await getAdvisorPortal(session.organizationId, body.data.userId);
  if (!portal?.enabled) return Response.json({ error: { code: "catalog_not_published", message: "Guarda y publica el catálogo del asesor antes de generar el código." } }, { status: 409 });
  if (portal.whatsappNumber.replace(/\D/g, "").length < 10) return Response.json({ error: { code: "whatsapp_required", message: "Configura un WhatsApp válido para publicar el catálogo." } }, { status: 422 });

  const code = createWebLinkCode();
  const tokenPrefix = code.slice(0, 16);
  await updateAdvisorWebLink(session.organizationId, portal.userId, {
    websiteOrigin,
    tokenHash: webLinkCodeHash(code),
    tokenPrefix,
  });
  const crmUrl = getEnv().APP_BASE_URL.replace(/\/$/, "");
  const src = `${crmUrl}${advisorPortalPath(session.organizationId, portal.slug)}?embed=${encodeURIComponent(code)}`;
  const snippet = `<iframe src="${escapeHtmlAttribute(src)}" title="Catálogo de ${escapeHtmlAttribute(portal.headline)}" loading="lazy" referrerpolicy="origin" style="width:100%;min-height:1100px;border:0" allow="clipboard-write"></iframe>`;
  return Response.json({ ok: true, websiteOrigin, tokenPrefix, embedUrl: src, snippet });
});

export const DELETE = withPermission("settings:access", async (session, req: Request) => {
  const blocked = await requireAdvisorSettingsModule(session, "/settings/portales");
  if (blocked) return blocked;
  await ensureAdvisorPortalSchema();
  const body = await parseBody(req, revokeSchema);
  if (!body.ok) return body.response;
  if (session.role === "member" && body.data.userId !== session.userId) return apiError(403, "forbidden", "Solo puedes revocar tu propio vínculo.");
  await updateAdvisorWebLink(session.organizationId, body.data.userId, {
    websiteOrigin: null,
    tokenHash: null,
    tokenPrefix: null,
  });
  return Response.json({ ok: true });
});
