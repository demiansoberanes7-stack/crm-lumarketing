import { z } from "zod";
import { apiError, parseBody, withOwner } from "@/lib/api";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { getBusinessGoogleCredentials } from "@/server/agenda/connectors/google-credentials";
import { resolveGoogleApp } from "@/server/agenda/google-app";
import { startGoogleOAuth } from "@/server/agenda/google-oauth";

export const dynamic = "force-dynamic";

/**
 * Abre el consentimiento de Google y devuelve la URL a la que ir.
 *
 * Quien conecta no aporta credenciales: la app es la de la instancia y el
 * refresh token lo obtiene el callback al volver de Google.
 */
const startSchema = z.object({
  calendarId: z.string().trim().optional(),
});

export const POST = withOwner(async (session, req: Request) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const body = await parseBody(req, startSchema);
  if (!body.ok) return body.response;

  const app = await resolveGoogleApp(session.organizationId);
  if (!app) {
    return apiError(409, "google_app_missing", "Falta configurar Google en el sistema antes de conectar una cuenta.");
  }

  // Volver a conectar sin decir calendario conserva el que ya estaba elegido.
  const current = body.data.calendarId ? null : await getBusinessGoogleCredentials(session.organizationId);
  const url = await startGoogleOAuth({
    organizationId: session.organizationId,
    ...app,
    calendarId: body.data.calendarId || current?.calendarId,
  });

  return Response.json({ url });
});
