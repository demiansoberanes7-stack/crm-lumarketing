import { NextResponse } from "next/server";
import { withManager } from "@/server/auth/advisor-scope";
import { getIntegration } from "@/server/integrations";
import { ga4ConnectionState, readGa4Metrics, resolveGa4, type Ga4Metrics } from "@/server/analytics/ga4";
import { recordSync } from "@/server/sync-state";
import { getGoogleAdsDashboard, type GoogleAdsDashboardResult } from "@/server/ads/google-ads-dashboard";

export const dynamic = "force-dynamic";

type Source = "google" | "meta" | "ga4";
type ConnectionStatus = "disconnected" | "configured" | "connected" | "error";
type SourceConnection = { status: ConnectionStatus; message?: string };
type DashboardData = {
  connections: Record<Source, SourceConnection>;
  ga4: Ga4Metrics | null;
  googleAds: GoogleAdsDashboardResult;
};

const hasText = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;

export const GET = withManager(async (session, req: Request) => {
  // Ventana del tablero (7d/30d/90d/1y); GA4 la respeta en sus reports.
  const period = new URL(req.url).searchParams.get("period") ?? "30d";
  const orgId = session.organizationId;
  // Google Ads no depende de Analytics: sale desde el principio.
  const googleAdsRead = getGoogleAdsDashboard(orgId, period);
  googleAdsRead.catch(() => undefined);
  const [metaIntegration, ga4Integration] = await Promise.all([
    getIntegration(orgId, "meta_ads"),
    getIntegration(orgId, "ga4"),
  ]);
  const metaCredentials = metaIntegration?.credentials ?? {};
  const ga4Credentials = ga4Integration?.credentials ?? {};

  const metaConfigured = hasText(metaCredentials.accessToken) && hasText(metaCredentials.adAccountId);
  const ga4Connection = ga4ConnectionState(ga4Credentials);

  const connections: Record<Source, SourceConnection> = {
    meta: { status: metaConfigured ? "configured" : "disconnected" },
    google: { status: "disconnected" },
    ga4: ga4Connection,
  };
  const ga4Parsed = await resolveGa4(orgId, ga4Credentials);
  const [googleAds, ga4Read] = await Promise.all([
    googleAdsRead,
    (async (): Promise<{ metrics: Ga4Metrics | null; connection: SourceConnection }> => {
      if (!ga4Parsed) return { metrics: null, connection: ga4Connection };
      try {
        const metrics = await readGa4Metrics(ga4Parsed, period);
        await recordSync(orgId, "ga4", { records: metrics.sessions, error: metrics.missing.length ? `Google no entregó: ${metrics.missing.join(", ")}` : null });
        return { metrics, connection: { status: "connected" } };
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        console.error("[analytics] GA4 read failed", error);
        await recordSync(orgId, "ga4", { error: detail });
        return { metrics: null, connection: { status: "error", message: detail.slice(0, 300) } };
      }
    })(),
  ]);
  connections.google = {
    status: googleAds.status,
    ...(googleAds.message ? { message: googleAds.message } : {}),
  };
  connections.ga4 = ga4Read.connection;

  // Meta Ads: las métricas de campaña viven en el Campaign Explorer (datos
  // persistidos por el poller cada 15 min), no aquí. Este endpoint solo
  // reporta el estado de la conexión para no duplicar llamadas a Graph.
  return NextResponse.json({ connections, ga4: ga4Read.metrics, googleAds } satisfies DashboardData);
});
