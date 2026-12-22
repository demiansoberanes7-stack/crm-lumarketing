import { z } from "zod";
import { apiError, parseBody } from "@/lib/api";
import { withPrimaryInstanceAdmin } from "@/server/global-channel/access";
import { channelSelection } from "@/server/global-channel/inventory";
import { getChannel, setChannelRule } from "@/server/global-channel/service";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const GET = withPrimaryInstanceAdmin(async (session, _req: Request, { params }: Context) => {
  const { id } = await params;
  const channel = await getChannel(session.organizationId, id);
  if (!channel) return apiError(404, "not_found", "Canal no encontrado");
  return Response.json({ instances: await channelSelection(channel) });
});

const ruleSchema = z.object({
  organizationId: z.string().min(1).max(255),
  productId: z.string().min(1).max(255).optional(),
  included: z.boolean(),
}).strict();

export const PUT = withPrimaryInstanceAdmin(async (session, req: Request, { params }: Context) => {
  const { id } = await params;
  const channel = await getChannel(session.organizationId, id);
  if (!channel) return apiError(404, "not_found", "Canal no encontrado");
  const body = await parseBody(req, ruleSchema);
  if (!body.ok) return body.response;
  if (!(await setChannelRule(session, channel, body.data))) {
    return apiError(404, "not_found", "La instancia o la propiedad ya no existe");
  }
  return Response.json({ instances: await channelSelection(channel) });
});
