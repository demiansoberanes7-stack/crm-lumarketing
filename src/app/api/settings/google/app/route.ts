import { z } from "zod";
import { apiError, parseBody, withOwner } from "@/lib/api";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { checkGoogleApp, saveInstanceGoogleApp } from "@/server/agenda/google-app";
import { isInstanceOwner } from "@/server/auth/on-signup";

export const dynamic = "force-dynamic";

const appSchema = z.object({
  clientId: z
    .string()
    .trim()
    .max(255)
    .regex(/^[\w.-]+\.apps\.googleusercontent\.com$/, "debe terminar en .apps.googleusercontent.com"),
  clientSecret: z.string().trim().min(1).max(255),
});

/**
 * Registra la app de Google de TODA la instancia. Solo quien la opera: el
 * propietario de un negocio cualquiera cambiaría la app con la que se conectan
 * los demás.
 */
export const PUT = withOwner(async (session, req: Request) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  if (!(await isInstanceOwner(session.userId))) {
    return apiError(403, "not_instance_owner", "Solo quien administra el sistema puede configurar la app de Google.");
  }
  const body = await parseBody(req, appSchema);
  if (!body.ok) return body.response;

  const check = await checkGoogleApp(body.data);
  if (!check.ok) return apiError(422, "google_app_invalid", check.error);

  await saveInstanceGoogleApp(session.userId, body.data);
  return Response.json({ ok: true });
});
