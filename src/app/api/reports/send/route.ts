import { z } from "zod";
import { apiError, parseBody, withAdmin } from "@/lib/api";
import { checkDistributedRateLimit } from "@/lib/rate-limit";
import { PERIODS, type Period } from "@/lib/reports";
import { featureOn } from "@/server/features";
import { reportConfig, sendReport } from "@/server/reports";

/** Enviar ahora, a la lista guardada. */
export const POST = withAdmin(async (session, req: Request) => {
  if (!featureOn("reportes")) return new Response(null, { status: 404 });
  const body = await parseBody(req, z.object({ period: z.enum(Object.keys(PERIODS) as [Period, ...Period[]]) }));
  if (!body.ok) return body.response;
  const config = await reportConfig(session.organizationId);
  if (!config.recipients.length) return apiError(422, "recipients", "Guarda primero a quién se envía.");
  const limit = await checkDistributedRateLimit(`report-send:${session.organizationId}`, { max: 5, windowMs: 10 * 60_000 });
  if (!limit.allowed) return apiError(429, "rate_limited", "Demasiados envíos seguidos; espera unos minutos.");
  const { sent, failed } = await sendReport(session.organizationId, config, body.data.period);
  return failed ? apiError(502, "send_failed", `Salieron ${sent} de ${config.recipients.length}. ${failed}`) : Response.json({ sent });
});
