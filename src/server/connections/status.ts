import { getBusinessGoogleCredentials } from "@/server/agenda/connectors/google-credentials";
import { agendaEnabled } from "@/server/agenda/flag";
import { listEmailAccounts } from "@/server/email/service";
import { getGoogleBusinessCredentials } from "@/server/google-business/credentials";
import { googleBusinessEnabled } from "@/server/google-business/flag";
import { getMarketplaceCredentials } from "@/server/mercado-libre/credentials";
import { isChannelEnabled } from "@/server/channels/enabled";

/**
 * Estado agregado de los conectores activos del negocio (Calendar y Buzón,
 * además de conectores opcionales conservados). Fuente única para la UI
 * (`/api/settings/connections-status`) y las acciones MCP.
 *
 * "connected" = existe una configuración guardada; NO es una prueba en vivo
 * (mismo criterio que `/api/settings/diagnostics`). Nunca incluye secretos:
 * solo banderas de estado e identificadores públicos de la cuenta.
 */
export async function getConnectionsStatus(organizationId: string) {
  const [googleCreds, emailAccounts, gbCreds, mlCreds] =
    await Promise.all([
      agendaEnabled() ? getBusinessGoogleCredentials(organizationId) : null,
      listEmailAccounts(organizationId),
      googleBusinessEnabled() ? getGoogleBusinessCredentials(organizationId) : null,
      isChannelEnabled("mercado_libre") ? getMarketplaceCredentials(organizationId) : null,
    ]);

  const enabledEmailAccounts = emailAccounts.filter((account) => account.enabled);

  return {
    status: {
      calendar: !agendaEnabled()
        ? "disabled"
        : googleCreds
          ? googleCreds.status === "error"
            ? "reconnect_required"
            : "connected"
          : "not_configured",
      google_business: !googleBusinessEnabled()
        ? "disabled"
        : gbCreds
          ? gbCreds.status === "error"
            ? "reconnect_required"
            : "connected"
          : "not_configured",
      mercado_libre: !isChannelEnabled("mercado_libre")
        ? "disabled"
        : mlCreds
          ? mlCreds.status === "reconnect_required" || mlCreds.status === "error"
            ? "reconnect_required"
            : "connected"
          : "not_configured",
      email: enabledEmailAccounts.length > 0 ? "connected" : "not_configured",
    },
    calendar_id: googleCreds?.calendarId ?? null,
    google_business_last_sync: gbCreds?.lastSyncedAt?.toISOString() ?? null,
    mercado_libre_last_polled: mlCreds?.lastPolledAt?.toISOString() ?? null,
    email_accounts: enabledEmailAccounts.map((account) => account.email),
  };
}
