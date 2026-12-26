import { z } from "zod";
import { apiError, parseBody, withOwner } from "@/lib/api";
import { GOOGLE_SERVICE_KEYS, type GoogleService } from "@/lib/google-services";
import { checkDistributedRateLimit } from "@/lib/rate-limit";
import { googleAnswer } from "@/server/google/http";
import { startServiceOAuth } from "@/server/google/oauth";

const schema = z.object({ service: z.enum(GOOGLE_SERVICE_KEYS as [GoogleService, ...GoogleService[]]), connectionId: z.string().min(1).max(255).nullish() }).strict();

/** Conectar o reconectar: devuelve la dirección de Google a la que ir. */
export const POST = withOwner(async (session, req: Request) => {
  const body = await parseBody(req, schema);
  if (!body.ok) return body.response;
  if (session.visiting) return apiError(403, "visiting", "Estás de visita en este negocio. Conecta Google desde el tuyo.");
  const limit = await checkDistributedRateLimit(`google-connect:${session.userId}`, { max: 20, windowMs: 10 * 60_000 });
  if (!limit.allowed) return apiError(429, "rate_limited", "Demasiados intentos; espera unos minutos.");
  return googleAnswer(async () => ({ url: await startServiceOAuth({ organizationId: session.organizationId, userId: session.userId, ...body.data }) }));
});
