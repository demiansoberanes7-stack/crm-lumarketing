import { z } from "zod";
import { apiError, parseBody, withOwner } from "@/lib/api";
import { checkDistributedRateLimit } from "@/lib/rate-limit";
import { connectServiceAccount } from "@/server/google/connections";
import { googleAnswer } from "@/server/google/http";
import { readServiceAccountFile } from "@/server/google/service-account";

const schema = z.object({ json: z.string().min(1, "Elige el archivo JSON.").max(20_000, "Ese archivo es demasiado grande para ser una clave de Google.") }).strict();

/** Conecta Analytics con el JSON de una cuenta de servicio. Se comprueba con Google antes de guardarlo y nunca se devuelve. */
export const POST = withOwner(async (session, req: Request) => {
  const body = await parseBody(req, schema);
  if (!body.ok) return body.response;
  if (session.visiting) return apiError(403, "visiting", "Estás de visita en este negocio. Conecta Google desde el tuyo.");
  const limit = await checkDistributedRateLimit(`google-connect:${session.userId}`, { max: 20, windowMs: 10 * 60_000 });
  if (!limit.allowed) return apiError(429, "rate_limited", "Demasiados intentos; espera unos minutos.");
  const file = readServiceAccountFile(body.data.json);
  if ("problem" in file) return apiError(422, "service_account", file.problem);
  return googleAnswer(async () => { await connectServiceAccount({ organizationId: session.organizationId, userId: session.userId, key: file.key }); return { email: file.key.client_email }; });
});
