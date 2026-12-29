"use client";

import { useEffect, useState } from "react";
import { BarChart3, DollarSign, Eye, MessagesSquare, MousePointerClick, Users } from "lucide-react";
import { CampaignTable, type CampaignRow } from "./campaign-explorer";
import { AreaChartCard, HorizontalBarChart, MountainChart } from "./lazy-charts";
import { bucketLabel } from "./series";
import { Metric, Panel } from "./overview-ui";

type Ga4Metrics = {
  sessions: number;
  users: number;
  newUsers: number;
  bounceRate: number;
  sources: { name: string; sessions: number }[];
  daily: { date: string; sessions: number }[];
  cities: { name: string; region: string; sessions: number }[];
  landings?: { path: string; sessions: number }[];
  campaigns?: { name: string; source: string; sessions: number }[];
  events?: { name: string; count: number }[];
  missing?: string[];
};

/** Los eventos que mide la página de inventario, en palabras. */
const EVENT_NAMES: Record<string, string> = { page_view: "Páginas vistas", session_start: "Visitas iniciadas", first_visit: "Primeras visitas", scroll: "Lectura hasta el final", click: "Clics a otros sitios", user_engagement: "Visitas con interacción", view_item: "Propiedades vistas", clic_whatsapp: "Clics en WhatsApp", generate_lead: "Solicitudes de contacto" };

function WebList({ title, rows, empty }: { title: string; rows: { name: string; value: number }[]; empty: string }) {
  return (
    <section aria-label={title} className="min-w-0">
      <h4 className="mb-2 text-sm font-bold">{title}</h4>
      {rows.length === 0 ? <p className="text-[13px] text-text-2">{empty}</p> : <ul className="divide-y rounded-lg border">{rows.slice(0, 8).map((row, index) => <li key={`${row.name}-${index}`} className="flex items-start justify-between gap-3 px-3 py-2 text-sm"><span className="min-w-0 break-words">{row.name}</span><strong className="shrink-0 tabular-nums">{row.value.toLocaleString("es-MX")}</strong></li>)}</ul>}
    </section>
  );
}

type GoogleAdsMetrics = {
  campaigns: { id: string; name: string; spend: number; impressions: number; clicks: number; conversions: number; conversionValue: number }[];
  totals: { spend: number; impressions: number; clicks: number; conversions: number; conversionValue: number; ctr: number | null; cpc: number | null; roas: number | null };
  currency: string;
};

type AnalyticsResponse = {
  connections: Record<string, { status: string; message?: string }>;
  ga4: Ga4Metrics | null;
  googleAds: { status: string; message?: string; metrics: GoogleAdsMetrics | null };
};

type MetaResponse = {
  daily: { date: string; spendCents: number; impressions: number; clicks: number; conversions: number }[];
  campaigns: CampaignRow[];
  totals: { spendCents: number; impressions: number; clicks: number; conversations: number; costPerConversationCents: number | null; conversions: number; ctr: number | null; roas: number | null; cpcCents: number | null };
  connection: { status: string; message?: string };
  currency: string;
};

function money(cents: number, currency: string) {
  try {
    return new Intl.NumberFormat("es-MX", { style: "currency", currency, maximumFractionDigits: 0 }).format(cents / 100);
  } catch {
    return `${(cents / 100).toLocaleString("es-MX", { maximumFractionDigits: 0 })} ${currency}`;
  }
}

function ConnectionNote({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="flex min-h-40 flex-col items-center justify-center rounded-lg border border-dashed border-border bg-subtle px-4 text-center">
      <BarChart3 className="h-6 w-6 text-text-3" aria-hidden="true" />
      <p className="mt-2 text-xs font-semibold text-text-2">{title}</p>
      <p className="mt-1 max-w-[42ch] text-[11px] text-text-3">{detail}</p>
    </div>
  );
}

/** Gráfica dentro de una tarjeta: título y separador, sin otra caja que robe ancho. */
function ChartBlock({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 border-t border-border pt-4">
      <h4 className="mb-2 text-[12.5px] font-semibold">{title}</h4>
      {children}
    </div>
  );
}

export function MarketingIntegrationsSection({
  period,
}: {
  period: string;
}) {
  const [analytics, setAnalytics] = useState<AnalyticsResponse | null>(null);
  const [meta, setMeta] = useState<MetaResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setFailed(false);
    void Promise.all([
      fetch(`/api/analytics/dashboard?period=${encodeURIComponent(period)}`, { signal: controller.signal })
        .then((response) => response.ok ? response.json() as Promise<AnalyticsResponse> : Promise.reject(new Error("analytics_failed"))),
      fetch(`/api/ads/campaigns?period=${encodeURIComponent(period)}`, { signal: controller.signal })
        .then((response) => response.ok ? response.json() as Promise<MetaResponse> : Promise.reject(new Error("meta_ads_failed"))),
    ])
      .then(([analyticsData, metaData]) => {
        if (controller.signal.aborted) return;
        setAnalytics(analyticsData);
        setMeta(metaData);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [period]);

  const ga4 = analytics?.ga4 ?? null;
  const googleAds = analytics?.googleAds;
  const metaTotals = meta?.totals;
  const metaCurrency = meta?.currency ?? "MXN";
  const metaError = meta?.connection.status === "error" ? meta.connection.message ?? "Meta rechazó la lectura." : null;

  return (
    <div className="space-y-4">
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel
          title="Google Analytics 4"
          subtitle={analytics?.connections.ga4?.status === "connected" ? "Lectura real · período seleccionado" : analytics?.connections.ga4?.message ?? "Métricas web, solo con conexión activa"}
        >
          {loading ? (
            <div className="h-[230px] animate-pulse rounded-lg bg-subtle" />
          ) : failed ? (
            <ConnectionNote title="No se pudieron leer GA4" detail="Revisa la integración y vuelve a cargar el dashboard." />
          ) : ga4 ? (
            <div className="space-y-4">
              <div className="grid gap-2 sm:grid-cols-2">
                <Metric label="Sesiones" value={ga4.sessions.toLocaleString("es-MX")} hint="en el período" icon={<Eye className="h-4 w-4" />} />
                <Metric label="Usuarios" value={ga4.users.toLocaleString("es-MX")} hint={`${ga4.newUsers.toLocaleString("es-MX")} nuevos`} icon={<Users className="h-4 w-4" />} />
                <Metric label="Usuarios nuevos" value={ga4.newUsers.toLocaleString("es-MX")} hint="en el período" icon={<Users className="h-4 w-4" />} />
                <Metric label="Rebote" value={`${(ga4.bounceRate * 100).toFixed(1)}%`} hint="tasa de sesiones sin interacción" />
              </div>
              <div className="grid gap-3 lg:grid-cols-2">
                <ChartBlock title="Sesiones por día">
                  <AreaChartCard data={ga4.daily.map((row) => ({ dia: bucketLabel(`${row.date.slice(0, 4)}-${row.date.slice(4, 6)}-${row.date.slice(6, 8)}`), sesiones: row.sessions }))} xKey="dia" yKeys={["sesiones"]} labels={{ sesiones: "Sesiones" }} height={190} />
                </ChartBlock>
                <ChartBlock title="Sesiones por fuente">
                  {ga4.sources.length > 0 ? <HorizontalBarChart data={ga4.sources.map((row) => ({ nombre: row.name, sesiones: row.sessions }))} yKey="nombre" xKey="sesiones" height={190} /> : <ConnectionNote title="Sin canales registrados" detail="GA4 no devolvió fuentes para este período." />}
                </ChartBlock>
              </div>
              <div className="grid gap-4 lg:grid-cols-2" data-ga4-detail>
                <WebList title="Páginas de entrada" rows={(ga4.landings ?? []).map((row) => ({ name: row.path, value: row.sessions }))} empty="Google no reportó páginas en el período." />
                <WebList title="Campañas" rows={(ga4.campaigns ?? []).map((row) => ({ name: `${row.name} (${row.source})`, value: row.sessions }))} empty="Ninguna visita llegó con una campaña marcada." />
                <WebList title="Eventos" rows={(ga4.events ?? []).map((row) => ({ name: EVENT_NAMES[row.name] ?? row.name, value: row.count }))} empty="Google no reportó eventos en el período." />
                <WebList title="Ciudades" rows={ga4.cities.map((row) => ({ name: row.region && row.region !== row.name ? `${row.name}, ${row.region}` : row.name, value: row.sessions }))} empty="Google no reportó ciudades en el período." />
              </div>
              {ga4.missing && ga4.missing.length > 0 && <p role="status" className="text-[13px] text-warning-text">Google no entregó en esta lectura: {ga4.missing.join(", ")}.</p>}
            </div>
          ) : (
            <ConnectionNote
              title={analytics?.connections.ga4?.status === "error" ? "GA4 necesita atención" : analytics?.connections.ga4?.status === "configured" ? "GA4 configurado, sin lectura" : "GA4 no está conectado"}
              detail={analytics?.connections.ga4?.message ?? "Configura la propiedad y service account en Ajustes → Marketing. No se muestra un cero como si fuese dato real."}
            />
          )}
        </Panel>

        <Panel
          title="Meta Business · Ads"
          subtitle={meta?.connection.status === "configured" ? "Campañas sincronizadas por el CRM" : meta?.connection.message ?? "Resultados de campañas, con conexión activa"}
        >
          {loading ? (
            <div className="h-[230px] animate-pulse rounded-lg bg-subtle" />
          ) : failed ? (
            <ConnectionNote title="No se pudieron leer Meta Ads" detail="Revisa la conexión y el permiso ads_read." />
          ) : metaTotals && (meta?.campaigns.length ?? 0) > 0 ? (
            <div className="space-y-4">
              {metaError && (
                <p role="alert" className="rounded-lg border border-border bg-subtle p-3 text-[12px] text-danger-text">
                  La última lectura falló; estas cifras pueden estar atrasadas. {metaError}
                </p>
              )}
              <div className="grid gap-2 sm:grid-cols-2">
                <Metric label="Inversión" value={money(metaTotals.spendCents, meta?.currency ?? "MXN")} hint="Meta Ads · período" icon={<DollarSign className="h-4 w-4" />} />
                <Metric label="Impresiones" value={metaTotals.impressions.toLocaleString("es-MX")} hint="veces que se mostró un anuncio" icon={<Eye className="h-4 w-4" />} />
                <Metric label="Clics" value={metaTotals.clicks.toLocaleString("es-MX")} hint={metaTotals.ctr != null ? `CTR ${metaTotals.ctr.toFixed(2)}%` : "CTR no disponible"} icon={<MousePointerClick className="h-4 w-4" />} />
                <Metric label="Conversaciones iniciadas" value={metaTotals.conversations.toLocaleString("es-MX")} hint="WhatsApp, Messenger e Instagram" icon={<MessagesSquare className="h-4 w-4" />} />
                <Metric label="Costo por conversación" value={metaTotals.costPerConversationCents != null ? new Intl.NumberFormat("es-MX", { style: "currency", currency: metaCurrency }).format(metaTotals.costPerConversationCents / 100) : "Sin datos"} hint="inversión entre conversaciones" icon={<DollarSign className="h-4 w-4" />} />
                <Metric label="Resultados" value={metaTotals.conversions.toLocaleString("es-MX")} hint={metaTotals.roas != null ? `ROAS ${metaTotals.roas.toFixed(2)}x` : "ROAS no disponible"} />
              </div>
              <ChartBlock title="Inversión por día">
                <MountainChart
                  data={meta?.daily.map((row) => ({ fecha: bucketLabel(row.date), inversion: row.spendCents / 100 })) ?? []}
                  xKey="fecha"
                  series={[{ key: "inversion", label: "Inversión" }]}
                  height={180}
                  format={(value) => money(value * 100, meta?.currency ?? "MXN")}
                />
              </ChartBlock>
              <ChartBlock title="Clics y resultados por día">
                <MountainChart
                  data={meta?.daily.map((row) => ({ fecha: bucketLabel(row.date), clicks: row.clicks, conversions: row.conversions })) ?? []}
                  xKey="fecha"
                  series={[{ key: "clicks", label: "Clics", color: "var(--series-3)" }, { key: "conversions", label: "Resultados", color: "var(--series-7)" }]}
                  height={180}
                />
              </ChartBlock>
              <ChartBlock title="Inversión por campaña">
                <HorizontalBarChart
                  data={(meta?.campaigns ?? []).slice(0, 8).map((row) => ({ campaña: row.name, inversión: row.spendCents / 100 }))}
                  yKey="campaña"
                  xKey="inversión"
                  format={(value) => money(value * 100, meta?.currency ?? "MXN")}
                />
              </ChartBlock>
            </div>
          ) : metaError ? (
            <ConnectionNote title="No se pudieron leer tus campañas" detail={metaError} />
          ) : meta?.connection.status === "configured" ? (
            <ConnectionNote title="Meta Ads configurado, sin campañas con gasto" detail="Los datos aparecerán cuando el sincronizador registre actividad en el período seleccionado." />
          ) : (
            <ConnectionNote title="Meta Ads no está conectado" detail="Conecta Meta Ads con permiso ads_read para mostrar inversión y resultados." />
          )}
        </Panel>
      </div>

      {meta && meta.campaigns.length > 0 && (
        <Panel title="Campañas de Meta Ads" subtitle="Período seleccionado. El alcance suma las personas de cada día, así que puede repetir a quien lo vio varios días.">
          <CampaignTable campaigns={meta.campaigns} currency={metaCurrency} />
        </Panel>
      )}

      <Panel
        title="Google Ads"
        subtitle={googleAds?.status === "connected" ? "Lectura directa de campañas · período seleccionado" : googleAds?.message ?? "Estado de la conexión de Google Ads"}
      >
        {loading ? (
          <div className="h-24 animate-pulse rounded-lg bg-subtle" />
        ) : googleAds?.metrics && googleAds.metrics.campaigns.length > 0 ? (
          <div className="space-y-4">
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            <Metric label="Inversión" value={money(googleAds.metrics.totals.spend, googleAds.metrics.currency)} hint="en el período" icon={<DollarSign className="h-4 w-4" />} />
            <Metric label="Impresiones" value={googleAds.metrics.totals.impressions.toLocaleString("es-MX")} hint={`${googleAds.metrics.campaigns.length} campañas`} icon={<Eye className="h-4 w-4" />} />
            <Metric label="Clics" value={googleAds.metrics.totals.clicks.toLocaleString("es-MX")} hint={googleAds.metrics.totals.ctr != null ? `CTR ${googleAds.metrics.totals.ctr.toFixed(2)}%` : "CTR N/D"} icon={<MousePointerClick className="h-4 w-4" />} />
            <Metric label="Conversiones" value={googleAds.metrics.totals.conversions.toLocaleString("es-MX")} hint={googleAds.metrics.totals.roas != null ? `ROAS ${googleAds.metrics.totals.roas.toFixed(2)}x` : "ROAS N/D"} />
          </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <ChartBlock title="Inversión por campaña">
                <HorizontalBarChart data={googleAds.metrics.campaigns.slice(0, 8).map((row) => ({ name: row.name, value: row.spend / 100 }))} yKey="name" xKey="value" format={(value) => money(value * 100, googleAds.metrics?.currency ?? "MXN")} />
              </ChartBlock>
              <ChartBlock title="Clics por campaña">
                <HorizontalBarChart data={googleAds.metrics.campaigns.slice(0, 8).map((row) => ({ name: row.name, value: row.clicks }))} yKey="name" xKey="value" colorOf={() => "var(--series-3)"} />
              </ChartBlock>
            </div>
          </div>
        ) : googleAds?.status === "connected" ? (
          <ConnectionNote title="Google Ads conectado, sin campañas con actividad" detail="No se recibieron impresiones ni costo en el período seleccionado." />
        ) : googleAds?.status === "configured" ? (
          <ConnectionNote title="Credenciales guardadas; falta completar lectura" detail={googleAds.message ?? "Revisa el Refresh Token de Google Ads para habilitar métricas reales."} />
        ) : googleAds?.status === "error" ? (
          <ConnectionNote title="Google Ads requiere atención" detail={googleAds.message ?? "No se pudo consultar la cuenta."} />
        ) : (
          <ConnectionNote title="Google Ads no está conectado" detail="Conecta la cuenta en Ajustes → Marketing para habilitar métricas." />
        )}
      </Panel>
    </div>
  );
}
