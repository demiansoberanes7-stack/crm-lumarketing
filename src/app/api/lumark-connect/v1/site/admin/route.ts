import { z } from "zod";
import { apiError, parseBody } from "@/lib/api";
import { siteSettingsSchema } from "@/lib/global-channel/settings";
import { authorizeGlobalChannel } from "@/server/global-channel/authorize";
import { channelRuleSchema, setChannelRule } from "@/server/global-channel/service";
import type { ChannelContext } from "@/server/global-channel/authorize";
import { saveSiteSettings, siteOptions, sitePanel, siteRoute } from "@/server/global-channel/site";

export const dynamic = "force-dynamic";

/**
 * Panel de integración del sitio. El administrador escribe la clave y la
 * contraseña del canal en su navegador; sin ellas el origen no abre nada.
 */
function adminRoute(handler: (req: Request, ctx: ChannelContext) => Promise<Response>) {
  return siteRoute(async (req, site) => {
    const auth = await authorizeGlobalChannel(req);
    if (auth instanceof Response) return auth;
    // Desde un sitio no se configura otro, aunque la clave sea válida.
    if (auth.channel.id !== site.channel.id) return apiError(403, "other_site", "Esa clave pertenece a otro sitio.");
    return handler(req, { channel: auth.channel, origin: site.origin });
  });
}

const panelResponse = async (channel: ChannelContext["channel"]) =>
  Response.json(await sitePanel(channel), { headers: { "cache-control": "no-store" } });

export const GET = adminRoute(async (_req, { channel }) => panelResponse(channel));

const settingsChange = z.object({ settings: siteSettingsSchema }).strict();
const selectionChange = z.object({ selection: channelRuleSchema }).strict();

export const PUT = adminRoute(async (req, ctx) => {
  const body = await parseBody(req, z.record(z.string(), z.unknown()));
  if (!body.ok) return body.response;
  // Se valida por sección para devolver el mensaje del campo por corregir.
  const invalid = (error: z.ZodError) => apiError(422, "invalid_body", error.issues[0]?.message ?? "Datos inválidos.");
  if ("settings" in body.data) {
    const change = settingsChange.safeParse(body.data);
    if (!change.success) return invalid(change.error);
    return panelResponse(await saveSiteSettings(ctx, change.data.settings));
  }
  const change = selectionChange.safeParse(body.data);
  if (!change.success) return invalid(change.error);
  if (!(await setChannelRule({ userId: null, origin: ctx.origin }, ctx.channel, change.data.selection))) {
    return apiError(404, "not_found", "La instancia o la propiedad ya no existe");
  }
  return panelResponse(ctx.channel);
});

export const OPTIONS = siteOptions;
