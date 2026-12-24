import { apiError, withOwner } from "@/lib/api";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { googleConnector } from "@/server/agenda/connectors/google";
import { getBusinessGoogleCredentials } from "@/server/agenda/connectors/google-credentials";

export const dynamic = "force-dynamic";

/** Prueba la conexión guardada del NEGOCIO; la personal muestra su estado en su tarjeta. */
export const POST = withOwner(async (session) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const stored = await getBusinessGoogleCredentials(session.organizationId);
  if (!stored) return apiError(409, "google_not_connected", "Conecta Google antes de probar la conexión");
  const check = await googleConnector.testConnection(stored);
  if (!check.ok) return apiError(422, "google_invalid", check.error);
  return Response.json({ ok: true, detail: check.detail ?? null });
});
