import { apiError, parseBody } from "@/lib/api";
import { z } from "zod";
import { siteSettingsSchema } from "@/lib/global-channel/settings";
import { withPrimaryInstanceAdmin } from "@/server/global-channel/access";
import { getChannel } from "@/server/global-channel/service";
import { saveSiteSettings } from "@/server/global-channel/site";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/** WhatsApp, contacto y redes que muestra el sitio, editados desde Ajustes. */
export const GET = withPrimaryInstanceAdmin(async (session, _req: Request, { params }: Context) => {
  const channel = await getChannel(session.organizationId, (await params).id);
  if (!channel) return apiError(404, "not_found", "Canal no encontrado");
  return Response.json({ settings: channel.settings });
});

export const PUT = withPrimaryInstanceAdmin(async (session, req: Request, { params }: Context) => {
  const channel = await getChannel(session.organizationId, (await params).id);
  if (!channel) return apiError(404, "not_found", "Canal no encontrado");
  if (channel.revokedAt) return apiError(409, "revoked", "El canal está revocado; crea una conexión nueva.");
  const body = await parseBody(req, z.unknown());
  if (!body.ok) return body.response;
  const settings = siteSettingsSchema.safeParse(body.data);
  // Solo el mensaje del campo por corregir: se muestra tal cual a quien captura.
  if (!settings.success) {
    return apiError(422, "invalid_body", settings.error.issues[0]?.message ?? "Datos inválidos.");
  }
  const saved = await saveSiteSettings({ channel, origin: null }, settings.data, session.userId);
  return Response.json({ settings: saved.settings });
});
