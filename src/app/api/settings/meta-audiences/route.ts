import { z } from "zod";
import { apiError, parseBody, withOwner } from "@/lib/api";
import { audiencesView, createAudience, removeAudience, syncAudiences } from "@/server/meta-audiences/service";

export const dynamic = "force-dynamic";

const schema = z.object({ segmentId: z.string().min(1).max(255) });

export const GET = withOwner(async (session) => Response.json(await audiencesView(session.organizationId)));

/** Crea el público en Meta y manda a quienes dieron permiso. */
export const POST = withOwner(async (session, req: Request) => {
  const body = await parseBody(req, schema);
  if (!body.ok) return body.response;
  const result = await createAudience(session.organizationId, body.data.segmentId);
  return result.ok ? Response.json(await audiencesView(session.organizationId)) : apiError(result.status, "audience", result.message);
});

/** Actualizar ahora, sin esperar la vuelta de cada hora. */
export const PUT = withOwner(async (session) => {
  await syncAudiences(session.organizationId);
  return Response.json(await audiencesView(session.organizationId));
});

export const DELETE = withOwner(async (session, req: Request) => {
  const body = await parseBody(req, schema);
  if (!body.ok) return body.response;
  const result = await removeAudience(session.organizationId, body.data.segmentId);
  return result.ok ? Response.json(await audiencesView(session.organizationId)) : apiError(result.status, "audience", result.message);
});
