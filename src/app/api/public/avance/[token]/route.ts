import { apiError, parseBody } from "@/lib/api";
import { requestClientKeyFromHeaders } from "@/lib/http/body";
import { clientNoteSchema } from "@/lib/project-control";
import { checkRateLimit } from "@/lib/rate-limit";
import { featureOn } from "@/server/features";
import { projectErrorResponse } from "@/server/projects/errors";
import { addClientNote } from "@/server/projects/progress";

export const dynamic = "force-dynamic";

/** Nota del cliente. Sin sesión: la firma de la liga es el permiso. */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  if (!featureOn("proyectos")) return new Response(null, { status: 404 });
  if (!checkRateLimit(`avance:${requestClientKeyFromHeaders(req.headers)}`, { windowMs: 60_000, max: 5 }).allowed) return apiError(429, "too_many", "Espera un minuto e intenta de nuevo.");
  const body = await parseBody(req, clientNoteSchema);
  if (!body.ok) return body.response;
  try {
    const note = await addClientNote((await params).token, body.data);
    return note ? Response.json({ note }) : apiError(404, "not_found", "Esta liga ya no está disponible.");
  } catch (error) { return projectErrorResponse(error); }
}
