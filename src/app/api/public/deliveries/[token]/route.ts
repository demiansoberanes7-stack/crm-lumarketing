import { apiError, parseBody } from "@/lib/api";
import { requestClientKeyFromHeaders } from "@/lib/http/body";
import { publicReplySchema } from "@/lib/project-control";
import { checkRateLimit } from "@/lib/rate-limit";
import { featureOn } from "@/server/features";
import { publicDelivery, respondDelivery, saveSurvey } from "@/server/projects/control";
import { projectErrorResponse } from "@/server/projects/errors";

export const dynamic = "force-dynamic";

/** Respuesta del cliente. Sin sesión: la firma del enlace es el permiso. */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  if (!featureOn("proyectos")) return new Response(null, { status: 404 });
  if (!checkRateLimit(`entrega:${requestClientKeyFromHeaders(req.headers)}`, { windowMs: 60_000, max: 20 }).allowed) return apiError(429, "too_many", "Espera un minuto e intenta de nuevo.");
  const delivery = await publicDelivery((await params).token);
  if (!delivery) return apiError(404, "not_found", "Este enlace no es válido.");
  const body = await parseBody(req, publicReplySchema);
  if (!body.ok) return body.response;
  try {
    if ("survey" in body.data) await saveSurvey(delivery, body.data.survey);
    else await respondDelivery(delivery.organizationId, delivery.id, { ...body.data, source: "cliente" });
    return Response.json({ ok: true });
  } catch (error) { return projectErrorResponse(error); }
}
