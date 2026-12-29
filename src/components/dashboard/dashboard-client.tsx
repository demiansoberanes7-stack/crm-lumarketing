"use client";

import { formatMoneyCents } from "@/lib/money";
import { recall, remember, warm } from "@/lib/remembered";
import { AcquisitionSection } from "@/components/dashboard/acquisition-section";
import { LandingSection } from "@/components/dashboard/landing-section";
import { PhoneOptions } from "@/components/phone-options";
import { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { Skeleton } from "@/components/ui/skeleton";
import { OpsOverview, opsUrl } from "./ops-overview";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { useTapAway } from "@/lib/use-tap-away";
import {
  AlertTriangle,
  Building2,
  CalendarCheck,
  CircleAlert,
  DollarSign,
  Factory,
  Handshake,
  ListTodo,
  LineChart,
  MessagesSquare,
  ShoppingBag,
  TrendingUp,
  Users,
} from "lucide-react";
import { formatPercent } from "./kpi-card";
import { approximateStageRecords, weightedStageAverage } from "@/server/dashboard/attention-metrics";
import { LOSS_REASON_KEY_LABELS } from "@/lib/loss-reason";
import { OriginLegend, MetricBadge, type MetricOrigin } from "./metric-badge";
import { DashboardCurrencyProvider, dashboardCurrencyValue, type DashboardCurrency } from "./currency-context";
import { Metric, Panel } from "./overview-ui";
import { IntegrationsSummary } from "./integrations-summary";
import { bucketLabel, buildStageStream, stageColors, type Bucket } from "./series";
import {
  AreaChartCard,
  GaugeChart,
  GroupedBars,
  HorizontalBarChart,
  MountainChart,
  PieChartCard,
} from "./lazy-charts";

// Está hasta abajo: se pide aparte, con su lugar apartado para que nada brinque.
const MarketingIntegrationsSection = dynamic(() => import("./marketing-integrations-section").then((m) => m.MarketingIntegrationsSection), { ssr: false, loading: () => <Skeleton className="h-[640px] rounded-xl" /> });

/** El Dashboard con su forma mientras llegan los números. */
function DashboardLoading() {
  return (
    <div role="status" className="loading-in h-full space-y-4 overflow-hidden p-4 sm:p-6">
      <span className="sr-only">Cargando dashboard…</span>
      <div className="space-y-2"><Skeleton className="h-3 w-32" /><Skeleton className="h-8 w-64" /></div>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">{[0, 1, 2, 3].map((item) => <Skeleton key={item} className="h-32 rounded-xl" />)}</div>
      <Skeleton className="h-80 rounded-xl" />
      <Skeleton className="h-64 rounded-xl" />
    </div>
  );
}

/** Sección por departamento, con el mismo estilo de tarjetas y paneles del bloque superior. */
function Department({ title, icon, origin, children }: {
  title: string; icon: React.ReactNode; origin: MetricOrigin; children: React.ReactNode;
}) {
  return (
    <section className="space-y-3">
      <div className="flex items-center gap-2 px-1">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-border bg-subtle text-text-2">{icon}</span>
        <h2 className="text-[14px] font-semibold tracking-[-0.01em]">{title}</h2>
        <MetricBadge origin={origin} className="ml-auto" />
      </div>
      {children}
    </section>
  );
}

const BOOKING_STATUS_LABELS: Record<string, string> = {
  agendada: "Agendadas",
  realizada: "Realizadas",
  concluida: "Concluidas",
  no_show: "No se realizaron",
  cancelada: "Canceladas",
};

const CHANNEL_LABELS: Record<string, string> = {
  whatsapp: "WhatsApp",
  instagram: "Instagram",
  messenger: "Messenger",
  tiktok: "TikTok",
  comments: "Comentarios",
  mercado_libre: "Mercado Libre",
  webchat: "Chat web",
};

const AGING_LABELS: Record<string, string> = { "1-30": "1 a 30 días", "31-60": "31 a 60 días", "61-90": "61 a 90 días", "91+": "Más de 90 días" };

/** Las claves internas («no_empezado») se leen como texto. */
const readable = (value: string) => {
  const text = value.replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
};

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="py-10 text-center text-sm text-muted-foreground">{children}</p>;
}

interface DashboardData {
  scope: { canFilter: boolean; advisorId: string | null; advisors: { id: string; name: string }[] };
  usdMxnRate: number | null;
  period: string;
  range: { from: string; to: string; timezone: string };
  projects: {
    total: number; active: number; archived: number; completed: number;
    completionRate: number; avgAdvance: number; highRisk: number;
    projectsByStage: { name: string; count: number }[];
    projectsByAssignee: { name: string; count: number }[];
    avgTimeByStage: { stage: string; avgDays: number }[];
  };
  tasks: {
    total: number; completed: number; pending: number; notStarted: number;
    completedThisWeek: number; pendingDueSoon: number; overdue: number; unassigned: number;
    byPriority: { name: string; count: number }[];
  };
  quotes: {
    total: number; sent: number; approved: number; approvalRate: number | null; excludedCurrency: number;
    avgTicket: number; pipelineValue: number; avgDiscount: number;
    byMonth: { month: string; sent: number; approved: number }[];
    byChannel: { name: string; count: number }[];
  };
  receivables: {
    totalPending: number; overdueCount: number; overdueAmount: number;
    overdueRate: number | null;
    aging: { bucket: string; amount: number }[];
    topDebtors: { id: string; concept: string; amount: number }[];
  };
  payments: {
    grossIncome: number; count: number; avgTicket: number;
    withReceipt: number; withReceiptRate: number;
    byMethod: { name: string; amount: number }[];
    byMonth: { month: string; amount: number }[];
  };
  expenses: {
    total: number; expenseVsIncome: number | null;
    byCategory: { name: string; amount: number }[];
    bySupplier: { name: string; amount: number }[];
    byMonth: { month: string; amount: number }[];
  };
  profitability: {
    netIncome: number; margin: number | null;
    incomeVsExpenses: { month: string; income: number; expense: number }[];
    weeklyCashFlow: { week: string; income: number; expense: number; net: number }[];
  };
  inbox: { active: number; unreadCount: number; byChannel: { name: string; count: number }[] };
  attention: {
    waitingCount: number; oldestWaitingMinutes: number | null;
    medianFirstReplyMinutes: number | null; repliedWithin15Rate: number | null;
    repliedWithin15Count: number; matureResponseCount: number;
    incomingByHour: { name: number; count: number }[];
    aiReplyRate: number | null; aiReplies: number; outboundReplies: number;
  };
  leadFollowup: { openLeads: number; untouched7Days: number };
  leadAttentionSales: {
    appointments: { leads: number; withBooking: number; rate: number | null };
    lossReasons: { name: string; count: number }[];
    avgDaysByStage: { name: string; avg_days: number; records: number; approximate_records: number }[];
  };
  pipelineSummary: { total: number; active: number; won: number };
  bucket: Bucket;
  stageStream: { bucket: string; stage: string; count: number }[];
  stagesNow: { name: string; kind: string; count: number }[];
  leadTrend: { bucket: string; prospects: number; appointments: number; won: number }[];
  bookingsByStatus: { name: string; count: number }[];
  byAdvisor: { id: string | null; name: string; prospects: number; active: number; appointments: number; won: number }[];
  customerSources: { name: string; count: number }[];
  googleBusiness: { locations: number; reviews: number; averageRating: number | null; newReviews: number; unansweredReviews: number };
  email: { accounts: number; unread: number; received: number; sent: number };
  intel: { activeTerms: number };
  integrationStatus: Record<string, string>;
  integrationFreshness: {
    googleBusinessLastSync: string | null;
    mercadoLibreLastPolled: string | null;
    intelLastIngest: string | null;
  };
  contacts: {
    total: number; active: number; newThisPeriod: number; prospectsNewThisPeriod: number; activityRate: number | null;
    bySource: { name: string; count: number }[];
  };
  otherCurrencies?: { currency: string; income: number; spent: number }[];
  offers: { total: number; negotiating: number; accepted: number; rejected: number; currentValue: number; excludedCurrency: number };
  gantt: {
    projects: { id: string; name: string; progress: number; startDate: string; endDate: string | null; status: string; risk: string | null }[];
    tasks: { id: string; title: string; status: string; priority: string | null; startDate: string; endDate: string | null }[];
  };
  ads: {
    attributedLeads: number; attributedConversations: number; convertedFromAds: number;
    conversions: { sent: number; pending: number; failed: number };
  };
  velocity: { closedThisPeriod: number; avgDaysToClose: number; fastestCloseDays: number; slowestCloseDays: number };
  margin: { serviceCostTotal: number; contribution: number; contributionPct: number | null; byService: { name: string; amount: number }[] };
  funnels: {
    commercial: { stage: string; value: number }[];
    channel: { stage: string; value: number }[];
    byChannel: { name: string; count: number }[];
  };
  health: {
    errors24h: { automations: number; webhooks: number; capi: number; messages: number; total: number };
  };
}

const PERIODS = [
  { value: "7d", label: "7 días" },
  { value: "30d", label: "30 días" },
  { value: "90d", label: "90 días" },
  { value: "1y", label: "1 año" },
];

/** «1 dic 2026» en la zona del negocio. */
function shortDate(iso: string, timeZone: string): string {
  return new Date(iso).toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric", timeZone });
}

export function DashboardClient({ userName, reports = false }: { userName: string; reports?: boolean }) {
  const [data, setData] = useState<DashboardData | null>(() => recall<DashboardData>("dashboard") ?? null);
  const [period, setPeriod] = useState("30d");
  /** Persona elegida por un administrador; vacío = todo el equipo. */
  const [advisor, setAdvisor] = useState("");
  useTapAway(advisor !== "", () => setAdvisor(""));
  const currency: DashboardCurrency = "MXN";
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const fetchData = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError("");
    // El bloque de arriba necesita también esto: se pide a la vez y no después.
    warm(opsUrl(period, advisor));
    try {
      const res = await fetch(`/api/dashboard?${new URLSearchParams({ period, ...(advisor ? { asesor: advisor } : {}) })}`, { signal });
      if (!res.ok) throw new Error("Error al cargar datos");
      const json = (await res.json()) as DashboardData;
      if (signal?.aborted) return;
      setData(json);
      // Al regresar se abre en 30 días y todo el equipo: solo eso se recuerda.
      if (period === "30d" && !advisor) remember("dashboard", json);
    } catch (e) { if (!signal?.aborted) setError(e instanceof Error ? e.message : "Error desconocido"); }
    finally { if (!signal?.aborted) setLoading(false); }
  }, [period, advisor]);

  useEffect(() => { const controller = new AbortController(); void fetchData(controller.signal); return () => controller.abort(); }, [fetchData]);

  // Al cambiar de período o asesor se conserva lo anterior, atenuado.
  if (loading && !data) {
    return (
      <DashboardLoading />
    );
  }

  if (error) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3">
        <p className="text-sm text-destructive">{error}</p>
        <button onClick={() => void fetchData()} className="text-sm underline">Reintentar</button>
      </div>
    );
  }

  if (!data) return null;

  const formatMoney = (cents: number) => dashboardCurrencyValue(cents, currency, data.usdMxnRate);
  const waitingHint = data.attention.oldestWaitingMinutes == null
    ? "Sin conversaciones esperando respuesta"
    : `Más antigua: ${Math.floor(data.attention.oldestWaitingMinutes / 60)} h ${Math.round(data.attention.oldestWaitingMinutes % 60)} min`;
  const pesos = (value: number) => formatMoney(Math.round(value * 100));
  const stageOrder = data.stagesNow.map((stage) => stage.name);
  const stream = buildStageStream(data.stageStream, stageOrder, data.bucket);
  const colorByStage = stageColors(stageOrder);
  const stagesWithLeads = data.stagesNow.filter((stage) => stage.count > 0);
  /** Todo el negocio, o solo lo de una persona. */
  const wholeTeam = data.scope.advisorId === null;
  const advisorName = data.scope.advisors.find((item) => item.id === data.scope.advisorId)?.name;
  const scopeLabel = wholeTeam ? "Todo el equipo" : data.scope.canFilter ? `Asesor: ${advisorName ?? ""}` : "Tus métricas";
  const cashFlow = data.bucket === "month"
    ? data.profitability.incomeVsExpenses.map((row) => ({ fecha: bucketLabel(`${row.month}-01`, "month"), Ingresos: row.income / 100, Gastos: row.expense / 100 }))
    : data.profitability.weeklyCashFlow.map((row) => ({ fecha: bucketLabel(row.week), Ingresos: row.income / 100, Gastos: row.expense / 100 }));
  const hasCash = cashFlow.some((row) => row.Ingresos > 0 || row.Gastos > 0);
  const tasksByStatus = [
    { name: "Terminadas", count: data.tasks.completed },
    { name: "Pendientes", count: data.tasks.pending },
    { name: "No empezadas", count: data.tasks.notStarted },
  ].filter((row) => row.count > 0);
  return (
    <DashboardCurrencyProvider value={{ currency, usdMxnRate: data.usdMxnRate, formatCurrency: formatMoney }}>
    <div className="flex h-full flex-col overflow-y-auto">
      {/* Cabecera discreta: contexto del módulo y el período. El saludo vive
          dentro del contenido, no aquí. */}
      <header className="header-surface z-10 flex shrink-0 sm:sticky sm:top-0 flex-wrap items-center justify-between gap-3 border-b px-4 py-2.5 backdrop-blur sm:px-6">
        <div className="min-w-0 max-sm:flex-1">
          <h1 className="text-base font-bold">Dashboard <span className="text-sm font-medium text-text-2">· {scopeLabel}</span></h1>
          <p className="text-[12.5px] text-text-2">
            <strong className="font-semibold text-foreground">{data.period}</strong>
            <span className="max-sm:block"><span className="max-sm:hidden"> · </span>{shortDate(data.range.from, data.range.timezone)} al {shortDate(data.range.to, data.range.timezone)}</span>
            <span className="max-sm:hidden"> · {currency}</span>
          </p>
        </div>
        <PhoneOptions active={advisor !== ""} />
        <div data-phone-extra className="flex max-w-full flex-wrap items-center gap-2">
          <Link href="/dashboard/trazabilidad" className="inline-flex min-h-10 items-center rounded-lg border border-border px-3 text-[12px] font-semibold hover:border-foreground max-md:min-h-11">Del anuncio a la venta</Link>
          <Link href="/dashboard/inmobiliario" className="inline-flex min-h-10 items-center rounded-lg border border-border px-3 text-[12px] font-semibold hover:border-foreground max-md:min-h-11">Inmobiliario</Link>
          {reports && <Link href="/dashboard/reporte" className="inline-flex min-h-10 items-center rounded-lg border border-border px-3 text-[12px] font-semibold hover:border-foreground max-md:min-h-11">Reporte</Link>}
          {data.scope.canFilter && (
            <select
              aria-label="Ver métricas por asesor"
              value={advisor}
              onChange={(event) => setAdvisor(event.target.value)}
              className="min-h-10 min-w-0 max-w-[220px] rounded-lg border border-border bg-background pl-3 pr-9 text-[12px] font-medium"
            >
              <option value="">Todos los asesores</option>
              {data.scope.advisors.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          )}
          <div role="group" aria-label="Período del panel" className="flex items-center gap-0.5 rounded-lg border border-border bg-subtle p-0.5">
            {PERIODS.map((p) => (
              <button key={p.value} type="button" onClick={() => setPeriod(p.value)} aria-pressed={period === p.value} className={cn("min-h-9 rounded-md px-2.5 text-[12px] font-medium transition-colors duration-150", period === p.value ? "bg-background text-foreground shadow-xs" : "text-text-2 hover:text-foreground")}>
                {p.label}
              </button>
            ))}
          </div>
        </div>
      </header>

      <div aria-busy={loading} className={cn("flex-1 space-y-4 p-4 transition-opacity sm:p-6", loading && "opacity-50")}>
        <OpsOverview
          period={period}
          advisor={advisor}
          wholeTeam={wholeTeam}
          currency={currency}
          usdMxnRate={data.usdMxnRate}
          userName={userName}
          kpis={{
            newProspects: data.contacts.prospectsNewThisPeriod,
            unreadMessages: data.inbox.unreadCount,
            unfinishedTasks: data.tasks.total - data.tasks.completed,
            grossIncome: data.payments.grossIncome,
            incomeCount: data.payments.count,
            grossExpenses: data.expenses.total,
            netIncome: data.profitability.netIncome,
            activeConversations: data.inbox.active,
            overdueTasks: data.tasks.overdue,
          }}
        />

        <Panel title="Movimiento comercial" subtitle="Prospectos nuevos, citas y cierres del período">
          {data.leadTrend.length ? (
            <MountainChart
              data={data.leadTrend.map((row) => ({ ...row, fecha: bucketLabel(row.bucket, data.bucket) }))}
              xKey="fecha"
              series={[
                { key: "prospects", label: "Prospectos nuevos" },
                { key: "appointments", label: "Citas" },
                { key: "won", label: "Cierres" },
              ]}
            />
          ) : <Empty>Sin prospectos, citas ni cierres en el período.</Empty>}
        </Panel>

        <AcquisitionSection period={period} advisor={advisor} wholeTeam={wholeTeam} />

        <LandingSection period={period} advisor={advisor} wholeTeam={wholeTeam} />

        {wholeTeam && data.byAdvisor.length > 0 && (
          <Panel title="Comparativo por asesor" subtitle="Leads activos hoy; prospectos, citas y cierres del período">
            <GroupedBars
              data={data.byAdvisor}
              nameKey="name"
              series={[
                { key: "active", label: "Leads activos" },
                { key: "prospects", label: "Prospectos nuevos" },
                { key: "appointments", label: "Citas" },
                { key: "won", label: "Cierres" },
              ]}
            />
          </Panel>
        )}

        <OriginLegend />

        <div className="grid gap-3 sm:grid-cols-2">
          <Link href="/inbox?filter=waiting" className="block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Metric icon={<MessagesSquare className="h-4 w-4" />} label="Clientes esperando respuesta" value={String(data.attention.waitingCount)} hint={waitingHint} />
          </Link>
          <Link href="/pipeline?pipeline=prospectos&sinSeguimiento=1" className="block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Metric icon={<AlertTriangle className="h-4 w-4" />} label="Prospectos sin seguimiento" value={String(data.leadFollowup.untouched7Days)} hint={`${data.leadFollowup.openLeads} oportunidades abiertas o calificadas`} />
          </Link>
        </div>

        <Department title="Atención" icon={<MessagesSquare className="h-4 w-4" />} origin="system">
          <div className="grid gap-3 sm:grid-cols-3">
            <Metric label="Primera respuesta" value={data.attention.medianFirstReplyMinutes != null ? `${Math.round(data.attention.medianFirstReplyMinutes)} min` : "Sin datos"} hint="mediana de conversaciones iniciadas en el período" />
            <Metric label="Respondidas antes de 15 min" value={data.attention.repliedWithin15Rate != null ? `${data.attention.repliedWithin15Rate.toFixed(1)}%` : "Sin datos"} hint={data.attention.matureResponseCount ? `${data.attention.repliedWithin15Count} de ${data.attention.matureResponseCount} conversaciones con plazo vencido` : "Aún no hay conversaciones con 15 min de observación"} />
            <Metric label="Respuestas de IA" value={data.attention.aiReplyRate != null ? `${data.attention.aiReplyRate.toFixed(1)}%` : "Sin datos"} hint={data.attention.outboundReplies ? `${data.attention.aiReplies} de ${data.attention.outboundReplies} mensajes salientes` : "Sin mensajes salientes en el período"} />
          </div>
          <div className="grid gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
            <Panel title="Horas con más mensajes entrantes" subtitle="Hora local del negocio">
              {data.attention.incomingByHour.length ? (
                <AreaChartCard
                  data={Array.from({ length: 24 }, (_, hour) => ({
                    hora: `${String(hour).padStart(2, "0")}:00`,
                    Mensajes: data.attention.incomingByHour.find((row) => row.name === hour)?.count ?? 0,
                  }))}
                  xKey="hora"
                  yKeys={["Mensajes"]}
                  height={236}
                />
              ) : <Empty>Sin mensajes entrantes en el período.</Empty>}
            </Panel>
            <Panel title="Respondidas antes de 15 min" subtitle="Conversaciones iniciadas en el período">
              {data.attention.repliedWithin15Rate != null
                ? <GaugeChart value={data.attention.repliedWithin15Rate} label="Respondidas antes de 15 min" height={200} color="var(--series-3)" />
                : <Empty>Aún no hay conversaciones para medir.</Empty>}
            </Panel>
          </div>
        </Department>

        <Department title="Ventas" icon={<ShoppingBag className="h-4 w-4" />} origin="system">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <Metric icon={<CalendarCheck className="h-4 w-4" />} label="Prospecto a cita" value={data.leadAttentionSales.appointments.rate != null ? `${data.leadAttentionSales.appointments.rate.toFixed(1)}%` : "Sin datos"} hint={`${data.leadAttentionSales.appointments.withBooking} de ${data.leadAttentionSales.appointments.leads} leads creados`} />
            <Metric icon={<Users className="h-4 w-4" />} label="Clientes nuevos" value={data.customerSources.length ? String(data.customerSources.reduce((sum, row) => sum + row.count, 0)) : "Sin datos"} hint="con fecha de alta en el período" />
            <Metric icon={<Handshake className="h-4 w-4" />} label="Días promedio por etapa" value={weightedStageAverage(data.leadAttentionSales.avgDaysByStage) != null ? `${weightedStageAverage(data.leadAttentionSales.avgDaysByStage)!.toFixed(1)} días` : "Sin datos"} hint={`${approximateStageRecords(data.leadAttentionSales.avgDaysByStage)} registros aproximados`} />
          </div>
          <div className="grid gap-4 xl:grid-cols-3">
            <Panel title="Motivos de pérdida" subtitle="Leads perdidos en el período">
              {data.leadAttentionSales.lossReasons.length ? <HorizontalBarChart data={data.leadAttentionSales.lossReasons.map((row) => ({ motivo: row.name === "sin_motivo" ? "Sin motivo" : LOSS_REASON_KEY_LABELS[row.name as keyof typeof LOSS_REASON_KEY_LABELS] ?? "Otros", Leads: row.count }))} yKey="motivo" xKey="Leads" height={200} colorOf={() => "var(--series-8)"} /> : <Empty>Sin pérdidas registradas en el período.</Empty>}
            </Panel>
            <Panel title="Tiempo promedio por etapa" subtitle={`${data.leadAttentionSales.avgDaysByStage.reduce((sum, row) => sum + row.records, 0)} transiciones · ${approximateStageRecords(data.leadAttentionSales.avgDaysByStage)} aproximadas`}>
              {data.leadAttentionSales.avgDaysByStage.length ? <HorizontalBarChart data={data.leadAttentionSales.avgDaysByStage.map((row) => ({ etapa: row.name, Días: Number(row.avg_days.toFixed(1)) }))} yKey="etapa" xKey="Días" height={200} colorOf={(name) => colorByStage.get(name) ?? "var(--series-1)"} /> : <Empty>Sin transiciones de etapa suficientes.</Empty>}
            </Panel>
            <Panel title="Origen de clientes nuevos" subtitle="Clientes dados de alta en el período">
              {data.customerSources.length ? <PieChartCard data={data.customerSources} nameKey="name" valueKey="count" inner height={220} /> : <Empty>Sin clientes nuevos en el período.</Empty>}
            </Panel>
          </div>
        </Department>

        {/* ── DIRECCIÓN Y CAJA ─────────────────── */}
        <Department title={wholeTeam ? "Dirección y caja" : "Ingresos y cartera"} icon={<Building2 className="h-4 w-4" />} origin="system">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Metric icon={<DollarSign className="h-4 w-4" />} label="Ingresos" value={formatMoney(data.payments.grossIncome)} hint={`${data.payments.count} pagos en el período`} />
            <Metric icon={<TrendingUp className="h-4 w-4" />} label={wholeTeam ? "Resultado neto" : "Pago promedio"} value={formatMoney(wholeTeam ? data.profitability.netIncome : data.payments.avgTicket)} hint={!wholeTeam ? "por pago en el período" : data.profitability.margin != null ? `${formatPercent(data.profitability.margin)} de margen` : "Sin base para calcular margen"} />
            <Metric icon={<CircleAlert className="h-4 w-4" />} label="Cartera vencida" value={formatMoney(data.receivables.overdueAmount)} hint={`${data.receivables.overdueCount} cuentas vencidas`} />
            <Metric icon={<Building2 className="h-4 w-4" />} label="Proyectos activos" value={String(data.projects.active)} hint={`${data.projects.highRisk} en riesgo alto`} />
          </div>
          {(data.otherCurrencies ?? []).length > 0 && (
            <p data-otras-monedas className="mt-2 text-xs text-text-2">
              En otra moneda, sin convertir ni sumar: {data.otherCurrencies!.map((row) => [
                row.income > 0 && `ingresos ${formatMoneyCents(row.income, row.currency)}`,
                row.spent > 0 && `gastos ${formatMoneyCents(row.spent, row.currency)}`,
              ].filter(Boolean).join(" y ")).join("; ")}.
            </p>
          )}
          <div className="grid gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
            <Panel title={wholeTeam ? "Flujo de caja" : "Ingresos de sus clientes"} subtitle={wholeTeam ? `Ingresos frente a gastos · ${currency}` : `Pagos registrados · ${currency}`}>
              {hasCash
                ? <AreaChartCard data={cashFlow} xKey="fecha" yKeys={wholeTeam ? ["Ingresos", "Gastos"] : ["Ingresos"]} height={236} format={pesos} />
                : <Empty>Sin movimientos de caja en el período.</Empty>}
            </Panel>
            <Panel title="Cartera vencida" subtitle={`Antigüedad de saldo · ${currency}`}>
              {data.receivables.overdueAmount > 0
                ? <HorizontalBarChart data={data.receivables.aging.map((row) => ({ plazo: AGING_LABELS[row.bucket] ?? row.bucket, saldo: row.amount / 100 }))} yKey="plazo" xKey="saldo" height={200} format={pesos} colorOf={() => "var(--series-2)"} />
                : <Empty>Sin saldos vencidos.</Empty>}
            </Panel>
          </div>
          <div className={cn("grid gap-4", wholeTeam && "xl:grid-cols-2")}>
            <Panel title="Ingresos por forma de pago" subtitle={`Pagos del período · ${currency}`}>
              {data.payments.byMethod.length
                ? <PieChartCard data={data.payments.byMethod.map((row) => ({ name: readable(row.name), monto: row.amount / 100 }))} nameKey="name" valueKey="monto" inner height={220} format={pesos} />
                : <Empty>Sin pagos en el período.</Empty>}
            </Panel>
            {wholeTeam && (
              <Panel title="Gastos por categoría" subtitle={`Egresos del período · ${currency}`}>
                {data.expenses.byCategory.length
                  ? <HorizontalBarChart data={data.expenses.byCategory.slice(0, 8).map((row) => ({ categoria: readable(row.name), monto: row.amount / 100 }))} yKey="categoria" xKey="monto" height={200} format={pesos} colorOf={() => "var(--series-2)"} />
                  : <Empty>Sin gastos en el período.</Empty>}
              </Panel>
            )}
          </div>
        </Department>

        {/* ── COMERCIAL ────────────────────────── */}
        <Department title="Comercial" icon={<ShoppingBag className="h-4 w-4" />} origin="system">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Metric icon={<Users className="h-4 w-4" />} label="Prospectos nuevos" value={String(data.contacts.prospectsNewThisPeriod)} hint="en el período" />
            <Metric icon={<TrendingUp className="h-4 w-4" />} label="Pipeline" value={formatMoney(data.quotes.pipelineValue)} hint="cotizaciones abiertas" />
            <Metric icon={<Users className="h-4 w-4" />} label="Leads activos" value={String(data.pipelineSummary.active)} hint={`de ${data.pipelineSummary.total} leads en Prospectos`} />
            <Metric icon={<Handshake className="h-4 w-4" />} label="Conversión de pipeline" value={data.pipelineSummary.total ? `${((data.pipelineSummary.won / data.pipelineSummary.total) * 100).toFixed(1)}%` : "Sin datos"} hint={`${data.pipelineSummary.won} ganados de ${data.pipelineSummary.total} leads`} />
          </div>
          <div className="grid gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
            <Panel title="Etapas del pipeline" subtitle="Leads en cada etapa a lo largo del período. Toca una etapa para verla sola.">
              {stream.data.length ? (
                <MountainChart data={stream.data} xKey="fecha" series={stream.series} height={300} />
              ) : <Empty>Sin leads en el pipeline durante el período.</Empty>}
            </Panel>
            <Panel title="Pipeline hoy" subtitle="Leads que hay ahora en cada etapa">
              {stagesWithLeads.length ? (
                <HorizontalBarChart data={stagesWithLeads} yKey="name" xKey="count" height={300} colorOf={(name) => stream.series.find((item) => item.key === name)?.color ?? colorByStage.get(name) ?? "var(--series-1)"} />
              ) : <Empty>Sin leads en el pipeline.</Empty>}
            </Panel>
          </div>
        </Department>

        {/* ── MARKETING Y ADQUISICIÓN ──────────── */}
        <Department title="Marketing y adquisición" icon={<LineChart className="h-4 w-4" />} origin="mixed">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Metric icon={<Users className="h-4 w-4" />} label="Prospectos atribuidos" value={String(data.ads.attributedLeads)} hint={`${data.ads.attributedConversations} conversaciones desde anuncios`} />
            <Metric icon={<MessagesSquare className="h-4 w-4" />} label="Conversaciones atribuidas" value={String(data.ads.attributedConversations)} hint="contactos desde campañas" />
            <Metric icon={<TrendingUp className="h-4 w-4" />} label="Clientes ganados desde ads" value={String(data.ads.convertedFromAds)} hint="atribución del CRM" />
            <Metric icon={<Users className="h-4 w-4" />} label="Prospectos nuevos" value={String(data.contacts.prospectsNewThisPeriod)} hint="captados en el período" />
          </div>
          {/* La inversión en anuncios es del negocio: no se reparte por asesor. */}
          {wholeTeam ? <MarketingIntegrationsSection period={period} /> : data.scope.canFilter ? (
            <p className="px-1 text-[12px] text-text-2">La inversión en anuncios es de todo el negocio. Elige «Todos los asesores» para verla.</p>
          ) : null}
        </Department>

        {/* ── OPERACIÓN, ATENCIÓN E INTEGRACIONES ─ */}
        <Department title="Operación y atención" icon={<Factory className="h-4 w-4" />} origin="system">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Metric icon={<Factory className="h-4 w-4" />} label="Proyectos activos" value={String(data.projects.active)} hint={`${data.projects.completed} completados`} />
            <Metric icon={<ListTodo className="h-4 w-4" />} label="Tareas abiertas" value={String(data.tasks.total - data.tasks.completed)} hint={`${data.tasks.completed} concluidas`} />
            <Metric icon={<AlertTriangle className="h-4 w-4" />} label="Tareas vencidas" value={String(data.tasks.overdue)} hint="requieren atención" />
            <Metric icon={<MessagesSquare className="h-4 w-4" />} label="Mensajes sin abrir" value={String(data.inbox.unreadCount)} hint={`${data.inbox.active} conversaciones activas`} />
          </div>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            <Panel title="Proyectos por etapa" subtitle="Cartera activa">
              {data.projects.projectsByStage.length
                ? <HorizontalBarChart data={data.projects.projectsByStage} yKey="name" xKey="count" height={200} colorOf={() => "var(--series-7)"} />
                : <Empty>Sin proyectos activos.</Empty>}
            </Panel>
            <Panel title="Avance de tareas" subtitle="Todas las tareas vigentes">
              {tasksByStatus.length ? <PieChartCard data={tasksByStatus} nameKey="name" valueKey="count" inner height={220} /> : <Empty>Sin tareas registradas.</Empty>}
            </Panel>
            <Panel title="Tareas por prioridad" subtitle="Pendientes y sin iniciar">
              {data.tasks.byPriority.length ? <PieChartCard data={data.tasks.byPriority} nameKey="name" valueKey="count" inner height={220} /> : <Empty>Sin tareas abiertas.</Empty>}
            </Panel>
            <Panel title="Resultado de las citas" subtitle="Citas con fecha en el período">
              {data.bookingsByStatus.length ? <PieChartCard data={data.bookingsByStatus.map((row) => ({ ...row, name: BOOKING_STATUS_LABELS[row.name] ?? readable(row.name) }))} nameKey="name" valueKey="count" inner height={220} /> : <Empty>Sin citas en el período.</Empty>}
            </Panel>
            <Panel title="Conversaciones por canal" subtitle="Con mensajes en el período">
              {data.inbox.byChannel.length ? <PieChartCard data={data.inbox.byChannel.map((row) => ({ ...row, name: CHANNEL_LABELS[row.name] ?? readable(row.name) }))} nameKey="name" valueKey="count" inner height={220} /> : <Empty>Sin mensajes en el período.</Empty>}
            </Panel>
          </div>
          {wholeTeam && <IntegrationsSummary
            status={data.integrationStatus}
            freshnessByProvider={data.integrationFreshness}
            googleBusiness={data.googleBusiness}
            email={data.email}
            intel={data.intel}
            mercadoLibreConversations={data.inbox.byChannel.find((row) => row.name === "mercado_libre")?.count ?? 0}
            capi={data.ads.conversions}
          />}
        </Department>
      </div>
    </div>
    </DashboardCurrencyProvider>
  );
}
