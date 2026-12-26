import { z } from "zod";
import { apiError, parseBody, withOwner } from "@/lib/api";
import { GOOGLE_SERVICE_KEYS, type GoogleService } from "@/lib/google-services";
import { disconnect } from "@/server/google/connections";

export const POST = withOwner(async (session, req: Request) => {
  const body = await parseBody(req, z.object({ service: z.enum(GOOGLE_SERVICE_KEYS as [GoogleService, ...GoogleService[]]) }).strict());
  if (!body.ok) return body.response;
  return (await disconnect(session.organizationId, body.data.service)) ? Response.json({ ok: true }) : apiError(404, "not_found", "Ese servicio ya no estaba conectado.");
});
