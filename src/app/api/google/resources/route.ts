import { z } from "zod";
import { apiError, parseBody, withOwner } from "@/lib/api";
import { GOOGLE_SERVICE_KEYS, isGoogleService, type GoogleService } from "@/lib/google-services";
import { googleAnswer } from "@/server/google/http";
import { listResources, selectResource } from "@/server/google/services";

export const dynamic = "force-dynamic";

export const GET = withOwner(async (session, req: Request) => {
  const service = new URL(req.url).searchParams.get("service");
  if (!isGoogleService(service)) return apiError(422, "service", "Servicio desconocido.");
  return googleAnswer(async () => ({ resources: await listResources(session.organizationId, service) }));
});

const schema = z.object({ service: z.enum(GOOGLE_SERVICE_KEYS as [GoogleService, ...GoogleService[]]), id: z.string().min(1).max(500) }).strict();
export const POST = withOwner(async (session, req: Request) => {
  const body = await parseBody(req, schema);
  if (!body.ok) return body.response;
  let found = true;
  const response = await googleAnswer(async () => { const resource = await selectResource(session.organizationId, body.data.service, body.data.id); found = Boolean(resource); return { resource }; });
  return found ? response : apiError(422, "resource", "Esa cuenta de Google no tiene acceso a ese recurso.");
});
