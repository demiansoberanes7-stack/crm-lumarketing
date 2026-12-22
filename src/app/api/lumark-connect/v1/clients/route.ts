import { apiError, parseBody } from "@/lib/api";
import { channelLeadSchema } from "@/lib/global-channel/lead";
import { authorizeGlobalChannel } from "@/server/global-channel/authorize";
import { registerChannelLead } from "@/server/global-channel/leads";

export const dynamic = "force-dynamic";

/** POST /api/lumark-connect/v1/clients (alias: /contacts) */
export async function POST(req: Request): Promise<Response> {
  const ctx = await authorizeGlobalChannel(req);
  if (ctx instanceof Response) return ctx;
  const body = await parseBody(req, channelLeadSchema);
  if (!body.ok) return body.response;
  const result = await registerChannelLead(ctx, body.data);
  if (!result.ok) return apiError(result.status, result.code, result.message);
  return Response.json(
    { ok: true, duplicate: result.duplicateRequest },
    { status: result.duplicateRequest ? 200 : 201 }
  );
}
