import { z } from "zod";
import { apiError, parseBody } from "@/lib/api";
import { withPrimaryInstanceAdmin } from "@/server/global-channel/access";
import { applyChannelAction, getChannel } from "@/server/global-channel/service";

export const dynamic = "force-dynamic";

const actionSchema = z.object({
  action: z.enum(["pausar", "reactivar", "revocar", "regenerar_contrasena"]),
  password: z.string().min(10, "La contraseña necesita al menos 10 caracteres").max(128).optional(),
}).strict();

type Context = { params: Promise<{ id: string }> };

export const PATCH = withPrimaryInstanceAdmin(async (session, req: Request, { params }: Context) => {
  const { id } = await params;
  const channel = await getChannel(session.organizationId, id);
  if (!channel) return apiError(404, "not_found", "Canal no encontrado");
  const body = await parseBody(req, actionSchema);
  if (!body.ok) return body.response;
  const result = await applyChannelAction(session, channel, body.data.action, body.data.password);
  if (!result) return apiError(409, "revoked", "El canal está revocado; crea una conexión nueva.");
  return Response.json(result, { headers: { "cache-control": "no-store" } });
});
