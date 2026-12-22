"use client";

import { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { cn } from "@/lib/utils";
import {
  Building2,
  Factory,
  Headset,
  LineChart,
  Server,
  ShoppingBag,
} from "lucide-react";
import { formatPercent } from "./kpi-card";
import { OriginLegend, MetricBadge, type MetricOrigin } from "./metric-badge";
import { DashboardCurrencyProvider, dashboardCurrencyValue, type DashboardCurrency } from "./currency-context";
import { Metric, Panel } from "./overview-ui";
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
  const divisor = 100 * (currency === "USD" ? data.usdMxnRate ?? 1 : 1);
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

        {/* ── DIRECCIÓN / GENERAL ─────────────── */}
        <Department title="Dirección · General" icon={<Building2 className="h-4 w-4" />} origin="system">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Metric label="Por Cobrar" value={formatMoney(data.receivables.totalPending)} hint={`${data.receivables.overdueCount} vencidos`} />
            <Metric label="Margen de contribución" value={formatMoney(data.margin.contribution)}
              hint={data.margin.contributionPct != null ? `${formatPercent(data.margin.contributionPct)} tras costos de servicio` : "Sin costos de servicio"} />
            <Metric label="Proyectos activos" value={String(data.projects.active)} hint={`${data.projects.archived} archivados`} />
            <Metric label="Ingresos registrados" value={formatMoney(data.payments.grossIncome)} hint={`${data.payments.count} pagos en el período`} />
          </div>
          <div className="grid gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
            <Panel title="Ingresos vs gastos mensual" subtitle={`Resultado de caja · ${currency}`}>
              <BarChartCard
                data={data.profitability.incomeVsExpenses.map((d) => ({ mes: d.month.slice(5), Ingresos: d.income / divisor, Gastos: d.expense / divisor }))}
                xKey="mes" yKey="Ingresos" yKeys={["Ingresos", "Gastos"]} height={236}
              />
            </Panel>
            <Panel title="Aging de deuda" subtitle="Saldo vencido por antigüedad">
              <StackedBarChart
                data={[{ bucket: "Vencido", ...Object.fromEntries(data.receivables.aging.map((a) => [a.bucket, a.amount / divisor])) }]}
                xKey="bucket" yKeys={["1-30", "31-60", "61-90", "91+"]} height={236}
              />
            </Panel>
          </div>
        </Department>

        {/* ── COMERCIAL / VENTAS ───────────────── */}
        <Department title="Comercial · Ventas" icon={<ShoppingBag className="h-4 w-4" />} origin="system">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Metric label="Pipeline vigente" value={formatMoney(data.quotes.pipelineValue)} hint="borrador + enviadas" />
            <Metric label="Velocidad de cierre" value={data.velocity.avgDaysToClose > 0 ? `${data.velocity.avgDaysToClose.toFixed(0)} d` : "N/D"}
              hint={data.velocity.closedThisPeriod > 0 ? `${data.velocity.closedThisPeriod} cerrados · (${data.velocity.fastestCloseDays.toFixed(0)}–${data.velocity.slowestCloseDays.toFixed(0)} d)` : "Sin cierres en el período"} />
            <Metric label="Ofertas en negociación" value={String(data.offers.negotiating)} hint={`${data.offers.accepted} aceptadas · ${data.offers.rejected} rechazadas`} />
            <Metric label="Monto en ofertas" value={formatMoney(data.offers.currentValue)} hint={`${data.offers.total} ofertas registradas`} />
          </div>
          <div className="grid gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
            <Panel title="Cotizaciones por mes" subtitle={`Enviadas frente a aprobadas · ${currency}`}>
              <AreaChartCard
                data={data.quotes.byMonth.map((d) => ({ mes: d.month.slice(5), Enviadas: d.sent, Aprobadas: d.approved }))}
                xKey="mes" yKeys={["Enviadas", "Aprobadas"]} height={236}
              />
            </Panel>
            <Panel title="Embudo comercial" subtitle="De prospectos a cliente activo">
              <FunnelChart data={data.funnels.commercial} formatValue={formatMoney} height={236} />
            </Panel>
          </div>
        </Department>

        {/* ── MARKETING / PUBLICIDAD ───────────── */}
        <Department title="Marketing · Publicidad" icon={<LineChart className="h-4 w-4" />} origin="mixed">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Metric label="Prospectos nuevos" value={String(data.contacts.prospectsNewThisPeriod)} hint="en el período elegido" />
            <Metric label="Leads atribuidos" value={String(data.ads.attributedLeads)} hint="desde campañas externas" />
            <Metric label="Conversiones enviadas" value={String(data.ads.conversions.sent)} hint={`${data.ads.conversions.failed} fallidas`} />
            <Metric label="Clientes activos" value={String(data.contacts.active)} hint={`${data.contacts.total} en cartera`} />
          </div>
          <div className="grid gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
            <Panel title="Origen de clientes" subtitle="Distribución por canal de adquisición">
              <PieChartCard data={data.contacts.bySource} nameKey="name" valueKey="count" inner height={236} />
            </Panel>
            <Panel title="Mensajes por canal" subtitle="Embudo de conversación a cierre">
              <FunnelChart data={data.funnels.channel} height={236} />
            </Panel>
          </div>
        </Department>

        {/* ── OPERACIONES / PROYECTOS ──────────── */}
        <Department title="Operaciones · Proyectos" icon={<Factory className="h-4 w-4" />} origin="system">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Metric label="Proyectos activos" value={String(data.projects.active)} hint={`${data.projects.completed} completados`} />
            <Metric label="Tareas abiertas" value={String(data.tasks.total - data.tasks.completed)} hint={`${data.tasks.completed} concluidas`} />
            <Metric label="Tareas vencidas" value={String(data.tasks.overdue)} hint="fuera de fecha" />
            <Metric label="Avance promedio" value={`${data.projects.avgAdvance.toFixed(0)}%`} hint={`${data.projects.highRisk} en riesgo alto`} />
          </div>
          <div className="grid gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
            <Panel title="Proyectos por etapa" subtitle="Cartera activa">
              <BarChartCard
                data={data.projects.projectsByStage.map((s) => ({ etapa: s.name, Proyectos: s.count }))}
                xKey="etapa" yKey="Proyectos" height={236}
              />
            </Panel>
            <Panel title="Tareas por prioridad" subtitle="Distribución de tareas abiertas">
              <PieChartCard data={data.tasks.byPriority} nameKey="name" valueKey="count" inner height={236} />
            </Panel>
          </div>
        </Department>

        {/* ── SOPORTE / BANDEJA ────────────────── */}
        <Department title="Soporte · Bandeja" icon={<Headset className="h-4 w-4" />} origin="system">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Metric label="Conversaciones activas" value={String(data.inbox.active)} hint="en el período" />
            <Metric label="Mensajes sin abrir" value={String(data.inbox.unreadCount)} hint="pendientes de leer" />
            <Metric label="Canales" value={String(data.inbox.byChannel.length)} hint="con actividad" />
            <Metric label="Mensajes entrantes" value={String(data.funnels.channel[0]?.value ?? 0)} hint="captados en el período" />
          </div>
          <div className="grid gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
            <Panel title="Conversaciones por canal" subtitle="Actividad de la bandeja">
              <PieChartCard data={data.inbox.byChannel} nameKey="name" valueKey="count" inner height={236} />
            </Panel>
            <Panel title="Embudo por canal" subtitle="De mensajes a cierre exitoso">
              <FunnelChart data={data.funnels.channel} height={236} />
            </Panel>
          </div>
        </Department>

        {/* ── INFRAESTRUCTURA / CALIDAD ────────── */}
        <Department title="Infraestructura · Calidad" icon={<Server className="h-4 w-4" />} origin="system">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Metric label="Errores en 24 h" value={String(data.health.errors24h.total)} hint="totales del sistema" />
            <Metric label="Automatizaciones" value={String(data.health.errors24h.automations)} hint="fallos de reglas" />
            <Metric label="Webhooks" value={String(data.health.errors24h.webhooks)} hint="entregas fallidas" />
            <Metric label="Mensajes" value={String(data.health.errors24h.messages)} hint="errores de envío" />
          </div>
          <Panel title="Errores por origen en 24 h" subtitle="Automatizaciones, webhooks y mensajes">
            <BarChartCard
              data={[
                { origen: "Automatizaciones", Errores: data.health.errors24h.automations },
                { origen: "Webhooks", Errores: data.health.errors24h.webhooks },
                { origen: "Mensajes", Errores: data.health.errors24h.messages },
              ]}
              xKey="origen" yKey="Errores" height={236}
            />
          </Panel>
        </Department>
      </div>
    </div>
    </DashboardCurrencyProvider>
  );
}
