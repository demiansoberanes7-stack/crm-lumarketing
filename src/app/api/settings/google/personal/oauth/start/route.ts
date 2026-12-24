import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { peekGoogleCredentials } from "@/server/agenda/connectors/google-credentials";
import { resolveGoogleApp } from "@/server/agenda/google-app";
import { startGoogleOAuth } from "@/server/agenda/google-oauth";

export const dynamic = "force-dynamic";

/**
 * Abre el consentimiento de Google para el calendario PERSONAL de quien está en
 * la sesión.
 *
 * Va la MISMA app que usa el negocio (la de la instancia), así que un miembro no
 * tiene nada que pegar y nada que poder estropear. Lo único suyo es a quién le
 * dice Google «sí, autorizo» — y por eso el `userId` sale de la sesión, se guarda
 * en el estado de un solo uso y el callback lo respeta.
 */
const startSchema = z.object({
  calendarId: z.string().trim().optional(),
});

export const POST = withAuth(async (session, req: Request) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const body = await parseBody(req, startSchema);
  if (!body.ok) return body.response;

  const app = await resolveGoogleApp(session.organizationId);
  if (!app) {
    return apiError(409, "google_app_missing", "Falta configurar Google en el sistema antes de conectar una cuenta.");
  }

  // Volver a conectar sin decir calendario conserva el que ya estaba elegido.
  const current = body.data.calendarId
    ? null
    : await peekGoogleCredentials(session.organizationId, session.userId);

  const url = await startGoogleOAuth({
    organizationId: session.organizationId,
    ...app,
    calendarId: body.data.calendarId || current?.calendarId || "primary",
    userId: session.userId,
  });

  return Response.json({ url });
});
