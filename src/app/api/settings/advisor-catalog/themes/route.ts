import { publicMessage } from "@/lib/public-error";
import { z } from "zod";
import { apiError, parseBody, withPermission, requireAdvisorSettingsModule } from "@/lib/api";
import { ensureAdvisorCatalogSchema } from "@/server/advisor-catalog/schema";
import { assertSafeThemeFolder, sanitizeThemeCss, sanitizeThemeTemplate, themeFolderSchema } from "@/server/advisor-catalog/theme";
import { listThemes, saveTheme } from "@/server/advisor-catalog/service";

export const dynamic = "force-dynamic";

const bodySchema = themeFolderSchema.extend({ css: z.string().max(120_000).default(""), template: z.string().max(120_000).default("") });
const noStore = { "Cache-Control": "no-store" };

export const GET = withPermission("settings:access", async (session, req: Request) => {
  const blocked = await requireAdvisorSettingsModule(session, "/settings/portales");
  if (blocked) return blocked;
  await ensureAdvisorCatalogSchema();
  const key = new URL(req.url).searchParams.get("key")?.trim() || undefined;
  const themes = await listThemes(session.organizationId, key);
  return Response.json({ themes }, { headers: noStore });
});

export const POST = withPermission("settings:access", async (session, req: Request) => {
  const blocked = await requireAdvisorSettingsModule(session, "/settings/portales");
  if (blocked) return blocked;
  await ensureAdvisorCatalogSchema();
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  try {
    assertSafeThemeFolder(body.data);
  } catch (error) {
    return apiError(422, "invalid_theme_manifest", publicMessage(error, "Carpeta de tema no válida."));
  }
  const previous = await listThemes(session.organizationId, body.data.key);
  const version = (previous[0]?.version ?? 0) + 1;
  const manifest = {
    ...body.data.manifest,
    css: sanitizeThemeCss(body.data.css),
    template: sanitizeThemeTemplate(body.data.template),
    assets: body.data.manifest.assets.filter((asset) => !asset.includes("..") && !/^[a-z]+:/i.test(asset)),
  };
  const saved = await saveTheme(session.organizationId, {
    themeKey: body.data.key,
    version,
    manifest,
    sourceFolderRef: body.data.folderRef,
    actorUserId: session.userId,
  });
  return Response.json({ ok: true, themeId: saved.id, version: saved.version }, { headers: noStore });
});
