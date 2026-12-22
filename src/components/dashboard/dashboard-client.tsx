"use client";

import { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { cn } from "@/lib/utils";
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
import {
  AreaChartCard,
  BarChartCard,
  FunnelChart,
  PieChartCard,
  StackedBarChart,
} from "./charts";

// Todo lo que dibuja con recharts se pide aparte (ssr: false): el dashboard es
// "use client" y sus hijos solo cargan datos en el navegador, así que el
// bundle inicial no arrastra la librería de gráficas.
const OpsOverview = dynamic(() => import("./ops-overview").then((m) => m.OpsOverview), { ssr: false });
const MarketingIntegrationsSection = dynamic(() => import("./marketing-integrations-section").then((m) => m.MarketingIntegrationsSection), { ssr: false });

/** Hasta 7 etapas con color propio; el resto se agrupa para no repetir tonos. */
const STREAM_MAX_STAGES = 7;

function buildStageStream(rows: { week: string; stage: string; count: number }[]) {
  const totals = new Map<string, number>();
  for (const row of rows) totals.set(row.stage, (totals.get(row.stage) ?? 0) + row.count);
  const ranked = [...totals].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const top = ranked.slice(0, STREAM_MAX_STAGES).map(([stage]) => stage);
  const keep = new Set(top);
  const hasOther = ranked.length > STREAM_MAX_STAGES;
  const stages = hasOther ? [...top, "Otras etapas"] : top;
  const weeks = [...new Set(rows.map((row) => row.week))].sort();
  const data = weeks.map((week) => {
    const point: Record<string, string | number> = { semana: week.slice(5) };
    for (const stage of stages) point[stage] = 0;
    for (const row of rows) {
      if (row.week !== week) continue;
      const stage = keep.has(row.stage) ? row.stage : "Otras etapas";
      point[stage] = (point[stage] as number) + row.count;
    }
    return point;
  });
  return { data, stages };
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

interface DashboardData {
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
  stageStream: { week: string; stage: string; count: number }[];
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

export function DashboardClient({ userName }: { userName: string }) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [period, setPeriod] = useState("30d");
  const currency: DashboardCurrency = "MXN";
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const fetchData = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/dashboard?period=${period}`, { signal });
      if (!res.ok) throw new Error("Error al cargar datos");
      const json = (await res.json()) as DashboardData;
      if (!signal?.aborted) setData(json);
    } catch (e) { if (!signal?.aborted) setError(e instanceof Error ? e.message : "Error desconocido"); }
    finally { if (!signal?.aborted) setLoading(false); }
  }, [period]);

  useEffect(() => { const controller = new AbortController(); void fetchData(controller.signal); return () => controller.abort(); }, [fetchData]);

  if (loading) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        <p className="text-sm text-muted-foreground">Cargando dashboard…</p>
      </div>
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
  const divisor = 100;
  const waitingHint = data.attention.oldestWaitingMinutes == null
    ? "Sin conversaciones esperando respuesta"
    : `Más antigua: ${Math.floor(data.attention.oldestWaitingMinutes / 60)} h ${Math.round(data.attention.oldestWaitingMinutes % 60)} min`;
  const stream = buildStageStream(data.stageStream);
  return (
    <DashboardCurrencyProvider value={{ currency, usdMxnRate: data.usdMxnRate, formatCurrency: formatMoney }}>
    <div className="flex h-full flex-col overflow-y-auto">
      {/* Cabecera discreta: contexto del módulo y el período. El saludo vive
          dentro del contenido, no aquí. */}
      <header className="header-surface sticky top-0 z-10 flex shrink-0 flex-wrap items-center justify-between gap-3 border-b px-4 py-2.5 backdrop-blur sm:px-6">
        <div className="min-w-0">
          <p className="kicker">Inicio</p>
          <p className="truncate text-[12.5px] text-text-2">
            {data.period} · {data.range.from.slice(0, 10)} a {data.range.to.slice(0, 10)} (UTC) · {currency}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Período del panel" className="flex items-center gap-0.5 rounded-lg border border-border bg-subtle p-0.5">
            {PERIODS.map((p) => (
              <button key={p.value} type="button" onClick={() => setPeriod(p.value)} aria-pressed={period === p.value} className={cn("min-h-9 rounded-md px-2.5 text-[12px] font-medium transition-colors duration-150", period === p.value ? "bg-background text-foreground shadow-xs" : "text-text-2 hover:text-foreground")}>
                {p.label}
              </button>
            ))}
          </div>
        </div>
      </header>

      <div className="flex-1 space-y-4 p-4 sm:p-6">
        <OpsOverview
          period={period}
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
              {data.attention.incomingByHour.length ? <BarChartCard data={data.attention.incomingByHour.map((row) => ({ hora: `${String(row.name).padStart(2, "0")}:00`, Mensajes: row.count }))} xKey="hora" yKey="Mensajes" height={236} /> : <p className="py-10 text-center text-sm text-muted-foreground">Sin datos de mensajes entrantes.</p>}
            </Panel>
            <Panel title="Atención de conversaciones" subtitle="Clientes que siguen esperando respuesta">
              <Metric icon={<MessagesSquare className="h-4 w-4" />} label="Esperando" value={String(data.attention.waitingCount)} hint={waitingHint} />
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
              {data.leadAttentionSales.lossReasons.length ? <BarChartCard data={data.leadAttentionSales.lossReasons.map((row) => ({ motivo: row.name === "sin_motivo" ? "Sin motivo" : LOSS_REASON_KEY_LABELS[row.name as keyof typeof LOSS_REASON_KEY_LABELS] ?? "Otros", Leads: row.count }))} xKey="motivo" yKey="Leads" height={220} /> : <p className="py-10 text-center text-sm text-muted-foreground">Sin pérdidas registradas en el período.</p>}
            </Panel>
            <Panel title="Tiempo promedio por etapa" subtitle={`${data.leadAttentionSales.avgDaysByStage.reduce((sum, row) => sum + row.records, 0)} transiciones · ${approximateStageRecords(data.leadAttentionSales.avgDaysByStage)} aproximadas`}>
              {data.leadAttentionSales.avgDaysByStage.length ? <BarChartCard data={data.leadAttentionSales.avgDaysByStage.map((row) => ({ etapa: row.name, Días: Number(row.avg_days.toFixed(1)) }))} xKey="etapa" yKey="Días" height={220} /> : <p className="py-10 text-center text-sm text-muted-foreground">Sin transiciones de etapa suficientes.</p>}
            </Panel>
            <Panel title="Origen de clientes nuevos" subtitle="Clientes con customer_since en el período">
              {data.customerSources.length ? <PieChartCard data={data.customerSources} nameKey="name" valueKey="count" inner height={220} /> : <p className="py-10 text-center text-sm text-muted-foreground">Sin clientes nuevos en el período.</p>}
            </Panel>
          </div>
        </Department>

        {/* ── DIRECCIÓN Y CAJA ─────────────────── */}
        <Department title="Dirección y caja" icon={<Building2 className="h-4 w-4" />} origin="system">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Metric icon={<DollarSign className="h-4 w-4" />} label="Ingresos" value={formatMoney(data.payments.grossIncome)} hint={`${data.payments.count} pagos en el período`} />
            <Metric icon={<TrendingUp className="h-4 w-4" />} label="Resultado neto" value={formatMoney(data.profitability.netIncome)} hint={data.profitability.margin != null ? `${formatPercent(data.profitability.margin)} de margen` : "Sin base para calcular margen"} />
            <Metric icon={<CircleAlert className="h-4 w-4" />} label="Cartera vencida" value={formatMoney(data.receivables.overdueAmount)} hint={`${data.receivables.overdueCount} cuentas vencidas`} />
            <Metric icon={<Building2 className="h-4 w-4" />} label="Proyectos activos" value={String(data.projects.active)} hint={`${data.projects.highRisk} en riesgo alto`} />
          </div>
          <div className="grid gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
            <Panel title="Flujo de caja" subtitle={`Ingresos frente a gastos · ${currency}`}>
              <AreaChartCard data={data.profitability.incomeVsExpenses.map((row) => ({ mes: row.month.slice(5), Ingresos: row.income / divisor, Gastos: row.expense / divisor }))} xKey="mes" yKeys={["Ingresos", "Gastos"]} height={236} />
            </Panel>
            <Panel title="Cartera vencida" subtitle={`Antigüedad de saldo · ${currency}`}>
              <StackedBarChart data={[{ vencida: "Vencida", ...Object.fromEntries(data.receivables.aging.map((row) => [row.bucket, row.amount / divisor])) }]} xKey="vencida" yKeys={["1-30", "31-60", "61-90", "91+"]} height={236} />
            </Panel>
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
          <div className="grid gap-4 xl:grid-cols-2">
            <Panel title="Cotizaciones por período" subtitle="Enviadas y aprobadas">
              {data.quotes.byMonth.some((row) => row.sent > 0 || row.approved > 0) ? (
                <AreaChartCard data={data.quotes.byMonth.map((row) => ({ mes: row.month.slice(5), Enviadas: row.sent, Aprobadas: row.approved }))} xKey="mes" yKeys={["Enviadas", "Aprobadas"]} height={236} />
              ) : <p className="py-10 text-center text-sm text-muted-foreground">Sin cotizaciones enviadas en el período.</p>}
            </Panel>
            <Panel title="Embudo comercial" subtitle="De prospecto a cierre">
              <FunnelChart data={data.funnels.commercial} height={236} />
            </Panel>
          </div>
          <Panel title="Etapas del pipeline" subtitle="Leads por etapa a lo largo del período">
            {stream.data.length && stream.stages.length ? (
              <AreaChartCard data={stream.data} xKey="semana" yKeys={stream.stages} height={264} stacked />
            ) : <p className="py-10 text-center text-sm text-muted-foreground">Sin movimientos de etapa en el período.</p>}
          </Panel>
        </Department>

        {/* ── MARKETING Y ADQUISICIÓN ──────────── */}
        <Department title="Marketing y adquisición" icon={<LineChart className="h-4 w-4" />} origin="mixed">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Metric icon={<Users className="h-4 w-4" />} label="Prospectos atribuidos" value={String(data.ads.attributedLeads)} hint={`${data.ads.attributedConversations} conversaciones desde anuncios`} />
            <Metric icon={<MessagesSquare className="h-4 w-4" />} label="Conversaciones atribuidas" value={String(data.ads.attributedConversations)} hint="contactos desde campañas" />
            <Metric icon={<TrendingUp className="h-4 w-4" />} label="Clientes ganados desde ads" value={String(data.ads.convertedFromAds)} hint="atribución del CRM" />
            <Metric icon={<Users className="h-4 w-4" />} label="Prospectos nuevos" value={String(data.contacts.prospectsNewThisPeriod)} hint="captados en el período" />
          </div>
          <MarketingIntegrationsSection period={period} />
        </Department>

        {/* ── OPERACIÓN, ATENCIÓN E INTEGRACIONES ─ */}
        <Department title="Operación y atención" icon={<Factory className="h-4 w-4" />} origin="system">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Metric icon={<Factory className="h-4 w-4" />} label="Proyectos activos" value={String(data.projects.active)} hint={`${data.projects.completed} completados`} />
            <Metric icon={<ListTodo className="h-4 w-4" />} label="Tareas abiertas" value={String(data.tasks.total - data.tasks.completed)} hint={`${data.tasks.completed} concluidas`} />
            <Metric icon={<AlertTriangle className="h-4 w-4" />} label="Tareas vencidas" value={String(data.tasks.overdue)} hint="requieren atención" />
            <Metric icon={<MessagesSquare className="h-4 w-4" />} label="Mensajes sin abrir" value={String(data.inbox.unreadCount)} hint={`${data.inbox.active} conversaciones activas`} />
          </div>
          <div className="grid gap-4 xl:grid-cols-3">
            <Panel title="Proyectos por etapa" subtitle="Cartera activa">
              <BarChartCard data={data.projects.projectsByStage.map((row) => ({ etapa: row.name, Proyectos: row.count }))} xKey="etapa" yKey="Proyectos" height={220} />
            </Panel>
            <Panel title="Tareas por prioridad" subtitle="Pendientes y sin iniciar">
              <PieChartCard data={data.tasks.byPriority} nameKey="name" valueKey="count" inner height={220} />
            </Panel>
            <Panel title="Conversaciones por canal" subtitle="Mensajes recibidos en el período">
              {data.inbox.byChannel.length ? <PieChartCard data={data.inbox.byChannel} nameKey="name" valueKey="count" inner height={220} /> : <p className="py-10 text-center text-sm text-muted-foreground">Sin mensajes en el período.</p>}
            </Panel>
          </div>
          <IntegrationsSummary
            status={data.integrationStatus}
            freshnessByProvider={data.integrationFreshness}
            googleBusiness={data.googleBusiness}
            email={data.email}
            intel={data.intel}
            mercadoLibreConversations={data.inbox.byChannel.find((row) => row.name === "mercado_libre")?.count ?? 0}
            capi={data.ads.conversions}
          />
        </Department>
      </div>
    </div>
    </DashboardCurrencyProvider>
  );
}
