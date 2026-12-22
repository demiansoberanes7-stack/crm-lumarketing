import { apiError, parseBody } from "@/lib/api";
import { authorizeGlobalChannel, type ChannelContext } from "@/server/global-channel/authorize";
import { channelSelection } from "@/server/global-channel/inventory";
import { channelRuleSchema, setChannelRule } from "@/server/global-channel/service";

export const dynamic = "force-dynamic";

async function selection({ channel }: ChannelContext): Promise<Response> {
  return Response.json(
    { ok: true, instances: await channelSelection(channel) },
    { headers: { "cache-control": "no-store" } }
  );
}

/** GET /api/lumark-connect/v1/global-channel/selection: todo lo publicable y lo que hoy se muestra. */
export async function GET(req: Request): Promise<Response> {
  const ctx = await authorizeGlobalChannel(req);
  return ctx instanceof Response ? ctx : selection(ctx);
}

/** PUT: quita o agrega una instancia o un artículo. Solo cambia lo que ve ESTE sitio. */
export async function PUT(req: Request): Promise<Response> {
  const ctx = await authorizeGlobalChannel(req);
  if (ctx instanceof Response) return ctx;
  const body = await parseBody(req, channelRuleSchema);
  if (!body.ok) return body.response;
  if (!(await setChannelRule({ userId: null, origin: ctx.origin }, ctx.channel, body.data))) {
    return apiError(404, "not_found", "La instancia o la propiedad ya no existe");
  }
  return selection(ctx);
}
