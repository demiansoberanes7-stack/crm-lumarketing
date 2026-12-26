import { z } from "zod";
import { apiError, parseBody, withAdmin } from "@/lib/api";
import { currentSessionId } from "@/lib/auth/session";
import { auditEnabled } from "@/server/audit/flag";
import { closeSessions, listSessions } from "@/server/audit/sessions";

export const dynamic = "force-dynamic";

export const GET = withAdmin(async (session) => {
  if (!auditEnabled()) return new Response(null, { status: 404 });
  return Response.json({ sessions: await listSessions(session, await currentSessionId()) });
});

const closeSchema = z.union([z.object({ sessionId: z.string().min(1).max(255) }).strict(), z.object({ userId: z.string().min(1).max(255) }).strict()]);

export const DELETE = withAdmin(async (session, req: Request) => {
  if (!auditEnabled()) return new Response(null, { status: 404 });
  const body = await parseBody(req, closeSchema);
  if (!body.ok) return body.response;
  const closed = await closeSessions(session, await currentSessionId(), body.data, req.headers);
  if (closed === 0) return apiError(404, "session_not_found", "Esa sesión ya no está abierta o no puedes cerrarla.");
  return Response.json({ closed });
});
