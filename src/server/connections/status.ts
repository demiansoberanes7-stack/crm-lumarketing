import { eq } from "drizzle-orm";
import { overview as googleOverview } from "@/server/google/connections";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { getIntegration } from "@/server/integrations";
import { getBusinessGoogleCredentials } from "@/server/agenda/connectors/google-credentials";
import { agendaEnabled } from "@/server/agenda/flag";
import { getCapiSettings } from "@/server/attribution/settings";
import { atribucionEnabled } from "@/server/attribution/flag";
import { listEmailAccounts } from "@/server/email/service";
import { getGoogleBusinessCredentials } from "@/server/google-business/credentials";
import { googleBusinessEnabled } from "@/server/google-business/flag";
import { getMarketplaceCredentials } from "@/server/mercado-libre/credentials";
import { isChannelEnabled } from "@/server/channels/enabled";
import { getIntelCredentials } from "@/server/intel/credentials";
import { intelEnabled } from "@/server/intel/flag";

/**
 * Estado agregado de conexiones de datos y canales directos no-Zernio. Fuente
 * única para la UI (`/api/settings/connections-status`) y las acciones MCP.
 *
 * "connected" = existe una configuración guardada; NO es una prueba en vivo
 * (mismo criterio que `/api/settings/diagnostics`). Nunca incluye secretos:
 * solo banderas de estado e identificadores públicos de la cuenta.
 */
export async function getConnectionsStatus(organizationId: string) {
  const db = getDb();
  const [googleData, metaAds, ga4, googleAds, googleCreds, capi, emailAccounts, gbCreds, mlCreds, intelCreds, whatsappMeta, waha, instagramMeta, messengerMeta] =
    await Promise.all([
      googleOverview(organizationId),
      getIntegration(organizationId, "meta_ads"),
      getIntegration(organizationId, "ga4"),
      getIntegration(organizationId, "google_ads"),
      agendaEnabled() ? getBusinessGoogleCredentials(organizationId) : null,
      atribucionEnabled() ? getCapiSettings(organizationId) : null,
      listEmailAccounts(organizationId),
      googleBusinessEnabled() ? getGoogleBusinessCredentials(organizationId) : null,
      isChannelEnabled("mercado_libre") ? getMarketplaceCredentials(organizationId) : null,
      intelEnabled() ? getIntelCredentials(organizationId) : null,
      db.select({ status: schema.metaCredentials.status })
        .from(schema.metaCredentials)
        .where(scoped(schema.metaCredentials.organizationId, organizationId))
        .limit(1),
      db.select({ status: schema.wahaCredentials.status })
        .from(schema.wahaCredentials)
        .where(scoped(schema.wahaCredentials.organizationId, organizationId))
        .limit(1),
      db.select({ status: schema.instagramCredentials.status })
        .from(schema.instagramCredentials)
        .where(scoped(schema.instagramCredentials.organizationId, organizationId, eq(schema.instagramCredentials.source, "meta")))
        .limit(1),
      db.select({ status: schema.messengerCredentials.status })
        .from(schema.messengerCredentials)
        .where(scoped(schema.messengerCredentials.organizationId, organizationId, eq(schema.messengerCredentials.source, "meta")))
        .limit(1),
    ]);

  const enabledEmailAccounts = emailAccounts.filter((account) => account.enabled);

  // Google Ads se conecta en la misma pantalla que Analytics, pero no es la misma tarjeta.
  const ads = googleData.services.find((item) => item.service === "ads");
  const visits = googleData.services.filter((item) => item.service === "analytics" || item.service === "search-console");
  const healthy = (items: typeof googleData.services) => items.every((item) => googleData.connections.find((owner) => owner.id === item.connectionId)?.status === "connected");

  return {
    status: {
      meta_ads: metaAds ? "connected" : "not_configured",
      ga4: visits.length ? (healthy(visits) ? "connected" : "error") : ga4 ? "connected" : "not_configured",
      google_ads: ads ? (healthy([ads]) ? (ads.resourceId ? "connected" : "not_configured") : "error") : googleAds ? "connected" : "not_configured",
      calendar: !agendaEnabled()
        ? "disabled"
        : googleCreds
          ? googleCreds.status === "error"
            ? "reconnect_required"
            : "connected"
          : "not_configured",
      capi: !atribucionEnabled() ? "disabled" : capi ? "connected" : "not_configured",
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
      intel: !intelEnabled() ? "disabled" : intelCreds ? "connected" : "not_configured",
      email: enabledEmailAccounts.length > 0 ? "connected" : "not_configured",
      whatsapp_meta: whatsappMeta[0]?.status ?? "not_configured",
      waha: waha[0]?.status ?? "not_configured",
      instagram_meta: !isChannelEnabled("instagram") ? "disabled" : instagramMeta[0]?.status ?? "not_configured",
      messenger_meta: !isChannelEnabled("messenger") ? "disabled" : messengerMeta[0]?.status ?? "not_configured",
    },
    meta_ads_account: (metaAds?.credentials.adAccountId as string | null) ?? null,
    ga4_property: visits.map((item) => item.resourceName).filter(Boolean).join(", ") || ((ga4?.credentials.propertyId as string | null) ?? null),
    google_ads_customer: ads?.resourceName ?? ((googleAds?.credentials.customerId as string | null) ?? null),
    calendar_id: googleCreds?.calendarId ?? null,
    google_business_last_sync: gbCreds?.lastSyncedAt?.toISOString() ?? null,
    mercado_libre_last_polled: mlCreds?.lastPolledAt?.toISOString() ?? null,
    intel_last_ingest: intelCreds?.lastIngestAt?.toISOString() ?? null,
    email_accounts: enabledEmailAccounts.map((account) => account.email),
  };
}
