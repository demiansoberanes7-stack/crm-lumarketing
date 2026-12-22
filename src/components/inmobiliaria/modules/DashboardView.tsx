import React from 'react';
import {
  ArrowUpRight,
  Building2,
  Calendar,
  KeyRound,
  MessageCircle,
  TrendingUp,
  UserPlus,
  type LucideIcon,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  Advisor,
  Lead,
  ModuleId,
  Property,
  RentalContract,
  RentPayment,
  RoleId,
  Visit,
} from '@/types/crm';
import {
  calculateDashboardSummary,
  formatMXN,
  scopeContractsByRole,
  scopeLeadsByRole,
  scopeVisitsByRole,
} from '@/lib/crm/crmLogic';
import { StatusBadge } from '@/components/inmobiliaria/ui/StatusBadge';
import { ChartLegend, ChartSimpleTooltip } from '@/components/ui/chart';

export interface DashboardViewProps {
  activeRole: RoleId;
  activeAdvisor: Advisor;
  advisors: Advisor[];
  properties: Property[];
  leads: Lead[];
  visits: Visit[];
  contracts: RentalContract[];
  payments: RentPayment[];
  onNavigate: (mod: ModuleId) => void;
  onSelectProperty: (prop: Property) => void;
}

const PIE_COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)'];
const MONTH_SHORT = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

function formatShortDate(value: string): string {
  const date = new Date(`${value.slice(0, 10)}T12:00:00`);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat('es-MX', { day: '2-digit', month: 'short' }).format(date);
}

function SectionHeading({ step, title, description }: { step: string; title: string; description?: string }) {
  return (
    <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <p className="kicker">{step}</p>
        <h2 className="mt-1 text-base font-semibold tracking-tight text-foreground">{title}</h2>
      </div>
      {description && <p className="text-xs text-text-3">{description}</p>}
    </div>
  );
}

function DashboardKpi({ label, value, sub, icon: Icon, onAction }: {
  label: string;
  value: string;
  sub: string;
  icon: LucideIcon;
  onAction: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onAction}
      className="stat-card group flex min-h-32 flex-col justify-between rounded-xl border border-border p-4 text-left shadow-xs transition-all hover:-translate-y-0.5 hover:border-border-strong hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-app"
    >
      <div className="flex items-start justify-between gap-3">
        <span className="text-xs font-medium leading-snug text-text-2">{label}</span>
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-subtle text-text-3 transition-colors group-hover:border-primary-soft group-hover:bg-primary-tint group-hover:text-primary-text">
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
      </div>
      <div className="mt-4">
        <p className="truncate font-sans text-2xl font-bold tracking-tight text-foreground tabular-nums" title={value}>
          {value}
        </p>
        <p className="mt-1 flex items-center justify-between gap-2 text-[11px] text-text-3 tabular-nums">
          <span className="truncate">{sub}</span>
          <ArrowUpRight className="h-3.5 w-3.5 shrink-0 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true" />
        </p>
      </div>
    </button>
  );
}

function asDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function buildMonthlyCollections(payments: RentPayment[]) {
  const now = new Date();
  return Array.from({ length: 6 }, (_, index) => {
    const month = new Date(now.getFullYear(), now.getMonth() - (5 - index), 1);
    const monthKey = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, '0')}`;
    const collectedMXN = payments
      .filter((payment) => {
        if (payment.currency !== 'MXN' || payment.status !== 'Pagado') return false;
        return payment.paidDate?.slice(0, 7) === monthKey;
      })
      .reduce((total, payment) => total + payment.amountMXN, 0);
    return {
      mes: `${MONTH_SHORT[month.getMonth()] ?? ''} ${String(month.getFullYear()).slice(-2)}`,
      cobradoMiles: Number((collectedMXN / 1_000).toFixed(1)),
    };
  });
}

function buildLeadEvolution(leads: Lead[], visits: Visit[]) {
  const now = new Date();
  const todayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
  return Array.from({ length: 8 }, (_, index) => {
    const weekStart = new Date(todayEnd);
    weekStart.setDate(weekStart.getDate() - (7 - index) * 7 - 6);
    weekStart.setHours(0, 0, 0, 0);
    const weekEnd = new Date(weekStart);
    weekEnd.setDate(weekEnd.getDate() + 7);
    const inWeek = (value?: string) => {
      const date = asDate(value);
      return date ? date >= weekStart && date < weekEnd : false;
    };
    const nuevos = leads.filter((lead) => inWeek(lead.createdAt)).length;
    const visitas = visits.filter((visit) => inWeek(visit.scheduledAtUtc ?? visit.date)).length;
    return {
      semana: `${weekStart.getDate()}/${weekStart.getMonth() + 1}`,
      nuevos,
      visitas,
    };
  });
}

function upcomingVisitDate(visit: Visit): Date | null {
  const value = visit.scheduledAtUtc ?? `${visit.date}T${visit.time || '23:59'}:00`;
  return asDate(value);
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  activeRole,
  activeAdvisor,
  advisors,
  properties,
  leads,
  visits,
  contracts,
  payments,
  onNavigate,
  onSelectProperty,
}) => {
  const summary = calculateDashboardSummary({
    properties,
    leads,
    visits,
    payments,
    contracts,
    advisors,
    role: activeRole,
    activeAdvisorId: activeAdvisor.id,
  });

  const scopedProps =
    activeRole === 'administrador'
      ? properties
      : properties.filter((p) => p.advisorId === activeAdvisor.id);
  const scopedLeads = scopeLeadsByRole(leads, activeRole, activeAdvisor.id);
  const scopedVisits = scopeVisitsByRole(visits, activeRole, activeAdvisor.id);
  const scopedContracts = scopeContractsByRole(contracts, activeRole, activeAdvisor.id);
  const scopedContractIds = new Set(scopedContracts.map((contract) => contract.id));
  const leadEvolutionSeries = buildLeadEvolution(scopedLeads, scopedVisits);
  const monthlyCollectionsSeries = buildMonthlyCollections(
    payments.filter((payment) => scopedContractIds.has(payment.contractId)),
  );
  const leadSources = [...scopedLeads.reduce((counts, lead) => {
    counts.set(lead.source, (counts.get(lead.source) ?? 0) + 1);
    return counts;
  }, new Map<string, number>())]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const leadSourceTotal = leadSources.reduce((total, source) => total + source.count, 0);
  const followUpLeads = scopedLeads
    .filter((lead) => lead.followUpStatus !== 'Al día')
    .sort((a, b) => Number(b.followUpStatus === 'Atrasado') - Number(a.followUpStatus === 'Atrasado'))
    .slice(0, 5);

  const statusDistribution = [
    { name: 'Disponible', value: scopedProps.filter((p) => p.status === 'Disponible').length },
    { name: 'En negociación', value: scopedProps.filter((p) => p.status === 'En negociación' || p.status === 'Apartada').length },
    { name: 'Rentada', value: scopedProps.filter((p) => p.status === 'Rentada').length },
    { name: 'Vendida', value: scopedProps.filter((p) => p.status === 'Vendida').length },
  ].filter((item) => item.value > 0);

  const visitWindowEnd = Date.now() + 7 * 86_400_000;
  const upcomingVisitsAll = scopedVisits
    .filter((v) => ['Pendiente', 'Aprobada', 'Tentativa', 'En curso', 'Reprogramada'].includes(v.status))
    .filter((v) => {
      const when = upcomingVisitDate(v)?.getTime();
      return when != null && when >= Date.now() && when <= visitWindowEnd;
    })
    .sort((a, b) => (a.scheduledAtUtc ?? a.date).localeCompare(b.scheduledAtUtc ?? b.date));
  const upcomingVisits = upcomingVisitsAll.slice(0, 5);

  const activityFeed = scopedProps
    .flatMap((prop) =>
      prop.activities.map((act) => ({
        ...act,
        propertyTitle: prop.title,
        property: prop,
      })),
    )
    .sort((a, b) => b.date.localeCompare(a.date));
  const recentActivities = (activityFeed.length > 0
    ? activityFeed
    : scopedProps
        .slice()
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((prop) => ({
          id: `created-${prop.id}`,
          date: prop.createdAt,
          author: 'Sistema',
          description: `Propiedad ${prop.code} agregada al inventario`,
          propertyTitle: prop.title,
          property: prop,
        }))
  ).slice(0, 5);

  const kpiCards = [
    {
      label: 'Prospectos por contactar',
      value: String(summary.newLeadsCount),
      sub: `${formatMXN(summary.pipelinePotentialMXN, true)} en pipeline`,
      icon: UserPlus,
      action: () => onNavigate('prospectos'),
    },
    {
      label: 'Seguimientos requeridos',
      value: String(scopedLeads.filter((lead) => lead.followUpStatus !== 'Al día').length),
      sub: `${scopedLeads.filter((lead) => lead.followUpStatus === 'Atrasado').length} atrasados`,
      icon: MessageCircle,
      action: () => onNavigate('prospectos'),
    },
    {
      label: 'Propiedades activas',
      value: String(summary.activeProperties),
      sub: `${scopedProps.length} en cartera`,
      icon: Building2,
      action: () => onNavigate('propiedades'),
    },
    {
      label: 'Visitas próximos 7 días',
      value: String(upcomingVisitsAll.length),
      sub: 'pendientes o confirmadas',
      icon: Calendar,
      action: () => onNavigate('agenda'),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Saludo personalizado + resumen de actividad */}
      <section className="relative overflow-hidden rounded-xl border border-border bg-subtle p-5 shadow-xs sm:p-6">
        <div className="pointer-events-none absolute -right-16 -top-24 h-56 w-56 rounded-full bg-primary-tint opacity-70 blur-3xl" />
        <div className="relative flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
          <div className="min-w-0">
            <p className="kicker text-primary-text">
              {activeRole === 'administrador'
                ? 'Dirección Comercial · Vista Global'
                : `Portafolio Personal · ${activeAdvisor.zone}`}
            </p>
            <h2 className="mt-2 font-sans text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
              Hola, {activeAdvisor.name.split(' ')[0]}
            </h2>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-text-2">
              {activeRole === 'administrador'
                ? `Supervisas ${properties.length} inmuebles en Baja California, ${leads.length} prospectos activos y ${contracts.length} contratos de renta.`
                : `Tienes ${summary.activeProperties} inmuebles activos asignados, ${summary.scheduledVisitsCount} visitas en agenda y ${summary.newLeadsCount} prospectos por contactar.`}
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('prospectos')}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-border-strong bg-card px-3.5 text-xs font-semibold text-text-2 shadow-xs transition-colors hover:bg-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Ir al Pipeline</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('agenda')}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-primary bg-primary px-3.5 text-xs font-semibold text-primary-foreground shadow-xs transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-subtle"
            >
              <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Ver Agenda</span>
            </button>
          </div>
        </div>
      </section>

      {/* KPI Grid */}
      <section aria-labelledby="dashboard-kpis" className="space-y-4">
        <SectionHeading step="01 · Indicadores" title="Panorama comercial" description="Selecciona una tarjeta para abrir su módulo" />
        <div id="dashboard-kpis" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {kpiCards.map((kpi) => (
            <DashboardKpi
              key={kpi.label}
              label={kpi.label}
              value={kpi.value}
              sub={kpi.sub}
              icon={kpi.icon}
              onAction={kpi.action}
            />
          ))}
        </div>
      </section>

      {/* Charts Row */}
      <section aria-labelledby="dashboard-charts" className="space-y-4">
        <SectionHeading step="02 · Análisis" title="Evolución y distribución" description="Datos del alcance de tu rol" />
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="chart-card rounded-xl border p-5 lg:col-span-8">
          <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
            <div>
              <h3 className="text-sm font-semibold text-foreground">Prospectos recibidos</h3>
              <p className="mt-1 text-xs text-text-3">Nuevos prospectos y visitas · últimas 8 semanas</p>
            </div>
            <ChartLegend
              items={[
                { label: 'Prospectos', color: 'var(--chart-1)' },
                { label: 'Visitas', color: 'var(--chart-2)' },
              ]}
              className="sm:justify-end"
            />
          </div>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={leadEvolutionSeries} margin={{ top: 8, right: 8, bottom: 0, left: -18 }}>
                <defs>
                  <linearGradient id="dashboard-new-leads" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.24} />
                    <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0.02} />
                  </linearGradient>
                  <linearGradient id="dashboard-visits" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--chart-2)" stopOpacity={0.22} />
                    <stop offset="100%" stopColor="var(--chart-2)" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="var(--chart-grid)" />
                <XAxis dataKey="semana" interval={0} tick={{ fontSize: 10, fill: 'var(--chart-text)' }} axisLine={false} tickLine={false} tickMargin={8} />
                <YAxis tick={{ fontSize: 11, fill: 'var(--chart-text)' }} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip content={<ChartSimpleTooltip />} />
                <Area type="monotone" dataKey="nuevos" name="Prospectos" stroke="var(--chart-1)" fill="url(#dashboard-new-leads)" strokeWidth={2} isAnimationActive={false} />
                <Area type="monotone" dataKey="visitas" name="Visitas" stroke="var(--chart-2)" fill="url(#dashboard-visits)" strokeWidth={2} isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="chart-card rounded-xl border p-5 lg:col-span-4">
          <div className="mb-3 flex items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-foreground">Origen de prospectos</h3>
              <p className="mt-1 text-xs text-text-3">{leadSourceTotal} registros visibles para tu rol</p>
            </div>
            <button type="button" onClick={() => onNavigate('prospectos')} className="text-xs font-semibold text-primary-text hover:underline">
              Ver pipeline <ArrowUpRight className="inline h-3 w-3" aria-hidden="true" />
            </button>
          </div>
          {leadSources.length > 0 ? (
            <div className="divide-y divide-border">
              {leadSources.map((source, index) => (
                <div key={source.name} className="flex items-center gap-3 py-3">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: PIE_COLORS[index % PIE_COLORS.length] }}
                  />
                  <span className="min-w-0 flex-1 truncate text-xs font-medium text-text-2">{source.name}</span>
                  <span className="text-xs font-semibold tabular-nums text-foreground">{source.count}</span>
                  <span className="w-9 text-right text-[11px] tabular-nums text-text-3">
                    {leadSourceTotal ? `${Math.round((source.count / leadSourceTotal) * 100)}%` : '0%'}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex h-52 flex-col items-center justify-center rounded-lg border border-dashed border-border bg-subtle text-center">
              <UserPlus className="h-6 w-6 text-text-3" aria-hidden="true" />
              <p className="mt-2 text-xs font-semibold text-text-2">Sin prospectos para analizar</p>
              <p className="mt-1 text-[11px] text-text-3">El origen aparecerá al registrar prospectos.</p>
            </div>
          )}
        </div>
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="chart-card rounded-xl border p-5">
          <div className="mb-4">
            <h3 className="text-sm font-semibold text-foreground">Cobranza recibida</h3>
            <p className="mt-1 text-xs text-text-3">Pagos de renta confirmados · últimos 6 meses · miles de MXN</p>
          </div>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlyCollectionsSeries} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
                <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="var(--chart-grid)" />
                <XAxis dataKey="mes" tick={{ fontSize: 11, fill: 'var(--chart-text)' }} axisLine={false} tickLine={false} tickMargin={8} />
                <YAxis tick={{ fontSize: 11, fill: 'var(--chart-text)' }} axisLine={false} tickLine={false} tickMargin={6} />
                <Tooltip cursor={{ fill: 'var(--chart-track)', opacity: 0.45 }} content={<ChartSimpleTooltip format={(value) => `$${value} mil MXN`} />} />
                <Bar dataKey="cobradoMiles" name="Cobrado" fill="var(--chart-1)" radius={[5, 5, 0, 0]} maxBarSize={30} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Distribución por estatus */}
        <div className="chart-card rounded-xl border p-5">
          <div className="mb-3">
            <h3 className="text-sm font-semibold text-foreground">
              Propiedades por estatus
            </h3>
            <p className="mt-1 text-xs text-text-3">
              Distribución de inventario
            </p>
          </div>
          {statusDistribution.length > 0 ? (
          <>
          <div className="h-44 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={statusDistribution}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={44}
                  outerRadius={68}
                  paddingAngle={3}
                  isAnimationActive={false}
                >
                  {statusDistribution.map((entry, idx) => (
                    <Cell key={entry.name} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip content={<ChartSimpleTooltip />} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <ul className="mt-2 space-y-1.5">
            {statusDistribution.map((entry, idx) => (
              <li key={entry.name} className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-2 text-text-2">
                  <span
                    className="h-2.5 w-2.5 rounded-sm"
                    style={{ backgroundColor: PIE_COLORS[idx % PIE_COLORS.length] }}
                  />
                  {entry.name}
                </span>
                <span className="font-semibold text-foreground tabular-nums">
                  {entry.value}
                </span>
              </li>
            ))}
          </ul>
          </>
          ) : (
            <div className="flex h-52 flex-col items-center justify-center rounded-lg border border-dashed border-border bg-subtle text-center">
              <Building2 className="h-6 w-6 text-text-3" aria-hidden="true" />
              <p className="mt-2 text-xs font-semibold text-text-2">Sin inventario para analizar</p>
              <p className="mt-1 text-[11px] text-text-3">La distribución aparecerá al registrar propiedades.</p>
            </div>
          )}
        </div>
        </div>
      </section>

      {/* Bottom Row: Activity, Upcoming Visits, Advisor Ranking */}
      <section aria-labelledby="dashboard-operation" className="space-y-4">
        <SectionHeading step="03 · Operación" title="Agenda, actividad y equipo" description="Lo que requiere seguimiento" />
        <div id="dashboard-operation" className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Próximas visitas */}
        <div className="ui-panel p-5 lg:col-span-4">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-foreground">
              Próximas visitas
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('agenda')}
              className="rounded-md text-xs font-semibold text-primary-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Abrir agenda
            </button>
          </div>

          {upcomingVisits.length > 0 ? (
          <div className="divide-y divide-border">
            {upcomingVisits.map((visit) => {
              const prop = properties.find((p) => p.id === visit.propertyId);
              const lead = leads.find((l) => l.id === visit.leadId);
              return (
                <div key={visit.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-foreground">
                      {prop?.title ?? 'Inmueble'}
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-text-3 tabular-nums">
                      {formatShortDate(visit.date)} · {visit.time} · {lead?.name ?? 'Prospecto'}
                    </p>
                  </div>
                  <StatusBadge status={visit.status} />
                </div>
              );
            })}
          </div>
          ) : (
            <div className="flex min-h-40 flex-col items-center justify-center rounded-lg border border-dashed border-border bg-subtle px-4 text-center">
              <Calendar className="h-6 w-6 text-text-3" aria-hidden="true" />
              <p className="mt-2 text-xs font-semibold text-text-2">No hay visitas próximas</p>
              <p className="mt-1 text-[11px] text-text-3">Agenda una visita para dar seguimiento.</p>
            </div>
          )}
        </div>

        {/* Actividad reciente */}
        <div className="ui-panel p-5 lg:col-span-4">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-foreground">
              Actividad reciente
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('propiedades')}
              className="rounded-md text-xs font-semibold text-primary-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Ver catálogo
            </button>
          </div>
          {recentActivities.length > 0 ? (
          <div className="space-y-3">
            {recentActivities.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectProperty(item.property)}
                className="block w-full rounded-lg border border-border bg-subtle p-3 text-left transition-colors hover:border-border-strong hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="flex items-center justify-between gap-2 text-[11px] text-text-3 tabular-nums">
                  <span className="truncate font-semibold text-text-2">
                    {item.propertyTitle}
                  </span>
                  <span className="shrink-0">{formatShortDate(item.date)}</span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-text-2 line-clamp-2">
                  {item.description}
                </p>
              </button>
            ))}
          </div>
          ) : (
            <div className="flex min-h-40 flex-col items-center justify-center rounded-lg border border-dashed border-border bg-subtle px-4 text-center">
              <Building2 className="h-6 w-6 text-text-3" aria-hidden="true" />
              <p className="mt-2 text-xs font-semibold text-text-2">Sin actividad reciente</p>
              <p className="mt-1 text-[11px] text-text-3">Los movimientos del inventario aparecerán aquí.</p>
            </div>
          )}
        </div>

        {/* Seguimiento de prospectos */}
        <div className="ui-panel p-5 lg:col-span-4">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h3 className="text-sm font-semibold text-foreground">
              Seguimientos requeridos
            </h3>
            <button type="button" onClick={() => onNavigate('prospectos')} className="text-xs font-semibold text-primary-text hover:underline">
              Abrir pipeline
            </button>
          </div>

          {followUpLeads.length > 0 ? (
          <div className="divide-y divide-border">
            {followUpLeads.map((lead) => (
              <div key={lead.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-foreground">{lead.name}</p>
                  <p className="mt-0.5 truncate text-[11px] text-text-3">
                    {lead.propertyId ? properties.find((property) => property.id === lead.propertyId)?.title ?? 'Propiedad sin nombre' : 'Sin propiedad vinculada'}
                  </p>
                </div>
                <span className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-semibold ${lead.followUpStatus === 'Atrasado' ? 'bg-danger-tint text-danger-text' : 'bg-warning-tint text-warning-text'}`}>
                  {lead.followUpStatus}
                </span>
              </div>
            ))}
          </div>
          ) : (
            <div className="flex min-h-40 flex-col items-center justify-center rounded-lg border border-dashed border-border bg-subtle px-4 text-center">
              <UserPlus className="h-6 w-6 text-text-3" aria-hidden="true" />
              <p className="mt-2 text-xs font-semibold text-text-2">Sin seguimientos requeridos</p>
              <p className="mt-1 text-[11px] text-text-3">Los prospectos que requieren atención aparecerán aquí.</p>
            </div>
          )}
        </div>
        </div>
      </section>
    </div>
  );
};
