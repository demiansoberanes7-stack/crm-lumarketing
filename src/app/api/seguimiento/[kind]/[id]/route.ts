import { apiError, parseBody, withAuth } from "@/lib/api";
import { followUpSchema } from "@/lib/outcomes";
import { bookingErrorResponse } from "@/server/agenda/http";
import { BookingError } from "@/server/agenda/service";
import { answerFollowUp, FollowUpError } from "@/server/outcomes/service";
import { forgetOps } from "@/server/dashboard/ops";
import { ProjectError, projectErrorResponse } from "@/server/projects/errors";

export const dynamic = "force-dynamic";
type Params = { params: Promise<{ kind: string; id: string }> };

/** Guarda en qué terminó: el registro se archiva o, si se reagendó, sigue activo con su nueva fecha. */
export const POST = withAuth(async (session, req: Request, ctx: Params) => {
  const { kind, id } = await ctx.params;
  if (kind !== "cita" && kind !== "tarea") return apiError(404, "not_found", "Eso no lleva seguimiento.");
  const body = await parseBody(req, followUpSchema);
  if (!body.ok) return body.response;
  try {
    await answerFollowUp(session, kind, id, body.data);
    forgetOps(session.organizationId);
    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof FollowUpError) return apiError(error.status, error.status === 409 ? "already_updated" : error.status === 404 ? "not_found" : "invalid_follow_up", error.message);
    if (error instanceof BookingError) return bookingErrorResponse(error);
    if (error instanceof ProjectError) return projectErrorResponse(error);
    throw error;
  }
});
