"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  ArrowRightLeft,
  Bot,
  CalendarDays,
  CircleAlert,
  FileText,
  Inbox,
  ListTodo,
  MessagesSquare,
  Sparkles,
} from "lucide-react";
import type { OpsData } from "@/server/dashboard/ops";
import { cn } from "@/lib/utils";
import { dashboardCurrencyValue, type DashboardCurrency } from "./currency-context";
import { AreaChartCard } from "./charts";
import { CHANNEL_LABEL, type Channel } from "@/lib/channels";

/**
 * Inicio al estilo panel de operaciones.
 *
 * La composición —tarjetas blancas sobre lienzo, métricas arriba, gráfico
 * ancho con panel lateral, y actividad/programadas abajo— viene de la
 * referencia; los números vienen de `/api/dashboard` y `/api/dashboard/ops`.
 * Lo que no existe en el backend (estado «running» del agente, actividad por
 * hora) no se dibuja como si existiera: se declara ausente.
 */

export type OverviewKpis = {
  newProspects: number;
  unreadMessages: number;
  unfinishedTasks: number;
  grossIncome: number;
  incomeCount: number;
  grossExpenses: number;
  netIncome: number;
  activeConversations: number;
  overdueTasks: number;
};

const APPOINTMENT_STATUS_LABEL: Record<string, string> = {
  agendada: "Agendada",
  realizada: "Realizada",
  no_show: "No asistió",
  cancelada: "Cancelada",
};

const APPOINTMENT_STATUS_CLASS: Record<string, string> = {
  agendada: "bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300",
  realizada: "bg-green-100 text-green-800 dark:bg-green-950/60 dark:text-green-300",
  no_show: "bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300",
  cancelada: "bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300",
};

const ACTIVITY_TYPE_LABEL: Record<string, string> = {
  tarea: "Tarea",
  cita: "Cita",
  alianza: "Alianza",
  deuda: "Deuda",
  capacitacion: "Capacitación",
  pago_servicio: "Pago de servicio",
  bloqueo: "Bloqueo",
};

const ACTIVITY_TYPE_CLASS: Record<string, string> = {
  tarea: "bg-violet-100 text-violet-800 dark:bg-violet-950/60 dark:text-violet-300",
  cita: "bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300",
  alianza: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300",
  deuda: "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300",
  capacitacion: "bg-purple-100 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300",
  pago_servicio: "bg-teal-100 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300",
  bloqueo: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
};

export function OpsOverview({
  period,
  kpis,
  userName,
  inboundByChannel,
  currency = "MXN",
  usdMxnRate = null,
}: {
  period: string;
  kpis: OverviewKpis;
  userName: string;
  inboundByChannel: { name: string; count: number }[];
  currency?: DashboardCurrency;
  usdMxnRate?: number | null;
}) {
  const [ops, setOps] = useState<OpsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setFailed(false);
      try {
        const res = await fetch(`/api/dashboard/ops?period=${period}`, { signal });
        if (!res.ok) throw new Error("ops_failed");
        const json = (await res.json()) as OpsData;
        if (!signal?.aborted) setOps(json);
      } catch {
        // Un fallo de lectura no es «no hay actividad»: se dice y se reintenta.
        if (!signal?.aborted) setFailed(true);
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [period]
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Buenos días" : hour < 19 ? "Buenas tardes" : "Buenas noches";
  const today = new Intl.DateTimeFormat("es-MX", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date());
  const inboundTotal = inboundByChannel.reduce((total, row) => total + row.count, 0);

  return (
    <section className="space-y-4">
      {/* Bienvenida: contexto, no un saludo vacío. */}
      <div className="flex flex-wrap items-end justify-between gap-3 px-1">
        <div className="min-w-0">
          <p className="kicker" suppressHydrationWarning>{today}</p>
          <h2
            className="mt-1 text-[26px] font-semibold leading-tight tracking-[-0.02em] sm:text-[30px]"
            suppressHydrationWarning
          >
            {greeting}, {userName}
          </h2>
          <p className="mt-1 text-[13px] text-text-2">
            {ops
              ? `${ops.agent.aiReplies24h} respuestas del agente y ${ops.agent.manualReplies24h} del equipo en las últimas 24 h.`
              : "Resumen de las últimas 24 horas."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full border border-border bg-background px-3 py-1.5 text-[12px] font-medium text-text-2">
            {kpis.activeConversations} conversaciones en el período
          </span>
          <span
            className={cn(
              "rounded-full px-3 py-1.5 text-[12px] font-medium",
              kpis.overdueTasks > 0
                ? "bg-warning-tint text-warning-text"
                : "bg-success-tint text-success-text"
            )}
          >
            {kpis.overdueTasks > 0
              ? `${kpis.overdueTasks} tareas vencidas`
              : "Sin tareas vencidas"}
          </span>
        </div>
      </div>

      {/* Métricas clave */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric
          icon={<MessagesSquare className="h-4 w-4" />}
          label="Mensajes sin abrir"
          value={String(kpis.unreadMessages)}
          hint="pendientes de leer en la bandeja"
        />
        <Metric
          icon={<Inbox className="h-4 w-4" />}
          label="Prospectos nuevos"
          value={String(kpis.newProspects)}
          hint="en el período elegido"
        />
        <Metric
          icon={<ListTodo className="h-4 w-4" />}
          label="Tareas sin concluir"
          value={String(kpis.unfinishedTasks)}
          hint="pendientes y sin iniciar en proyectos activos"
        />
        <Metric
          label="Ingresos registrados"
          value={dashboardCurrencyValue(kpis.grossIncome, currency, usdMxnRate)}
          hint={`Egresos ${dashboardCurrencyValue(kpis.grossExpenses, currency, usdMxnRate)} · Neto ${dashboardCurrencyValue(kpis.netIncome, currency, usdMxnRate)}`}
          detail={`${kpis.incomeCount} ${kpis.incomeCount === 1 ? "ingreso registrado" : "ingresos registrados"}`}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
        <Panel
          title="Actividad de mensajería"
          subtitle="Mensajes entrantes frente a respuestas del agente y del equipo"
          action={
            <Link href="/inbox" className="inline-flex items-center gap-1 text-[12px] font-medium text-text-2 hover:text-foreground">
              Bandeja <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          }
        >
          {loading ? (
            <ChartSkeleton />
          ) : failed ? (
            <InlineError onRetry={() => void load()} />
          ) : ops ? (
            <AreaChartCard
              data={ops.series}
              xKey="day"
              yKeys={["inbound", "manual", "ai"]}
              labels={{ inbound: "Entrantes", manual: "Equipo", ai: "Agente IA" }}
              height={236}
            />
          ) : null}
        </Panel>

        <Panel title="Origen de mensajes" subtitle={`${inboundTotal} entrantes en el período`}>
          {inboundByChannel.length > 0 ? (
            <ul className="divide-y divide-border">
              {inboundByChannel.map((row, index) => (
                <li key={row.name} className="flex items-center gap-3 py-3">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: `var(--chart-${(index % 6) + 1})` }} />
                  <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-text-2">{CHANNEL_LABEL[row.name as Channel] ?? row.name}</span>
                  <span className="text-[12px] font-semibold tabular-nums">{row.count}</span>
                  <span className="w-9 text-right text-[11px] tabular-nums text-text-3">{inboundTotal ? `${Math.round((row.count / inboundTotal) * 100)}%` : "0%"}</span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="Sin mensajes en el período" hint="Los canales aparecerán aquí cuando recibas mensajes." />
          )}
        </Panel>
      </div>

      {/* Historial de citas reemplaza el gráfico sin actividad del agente. */}
      <Panel
        title="Historial de citas"
        subtitle="Fechas, contacto, responsable y detalles de cada cita"
        action={
          <Link href="/bookings" className="inline-flex items-center gap-1 text-[12px] font-medium text-text-2 hover:text-foreground">
            Agenda <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        }
      >
          {loading ? (
            <ListSkeleton />
          ) : failed ? (
            <InlineError onRetry={() => void load()} />
          ) : ops && ops.appointments.length === 0 ? (
            <EmptyState
              title="Todavía no hay citas registradas"
              hint="Las citas de la agenda aparecerán aquí con su fecha y los datos relevantes."
            />
          ) : (
            <ol className="divide-y divide-border">
              {ops?.appointments.map((appointment) => {
                const scheduledAt = new Date(appointment.scheduledAt);
                const date = new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", year: "numeric" }).format(scheduledAt);
                const time = new Intl.DateTimeFormat("es-MX", { hour: "2-digit", minute: "2-digit" }).format(scheduledAt);
                const status = APPOINTMENT_STATUS_LABEL[appointment.status] ?? "Sin estado";
                const statusClass = APPOINTMENT_STATUS_CLASS[appointment.status] ?? "bg-subtle text-text-3";
                const activityType = ACTIVITY_TYPE_LABEL[appointment.activityType] ?? appointment.activityType.replace(/_/g, " ");
                const activityTypeClass = ACTIVITY_TYPE_CLASS[appointment.activityType] ?? "bg-subtle text-text-2";
                return (
                  <li key={appointment.id} className="flex items-start gap-3 py-3">
                    <span className={cn(
                      "grid h-9 w-9 shrink-0 place-items-center rounded-lg",
                      statusClass
                    )}>
                      <CalendarDays className="h-4 w-4" strokeWidth={1.8} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="text-[13px] font-semibold">{appointment.title}</span>
                        <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-semibold", statusClass)}>{status}</span>
                      </span>
                      <span className="mt-1 flex flex-wrap items-center gap-1.5 text-[12px] font-medium text-text-2"><span>{date} · {time}</span><span className={cn("rounded-full px-2 py-0.5 text-[10px] font-semibold", activityTypeClass)}>{activityType}</span></span>
                      <span className="mt-0.5 block text-[11px] text-text-3">
                        {[appointment.contactName, appointment.assigneeName ? `Responsable: ${appointment.assigneeName}` : null, appointment.location].filter(Boolean).join(" · ") || "Sin contacto, responsable o ubicación adicional"}
                      </span>
                      {appointment.notes && <span className="mt-1 block whitespace-pre-wrap break-words text-[11px] text-text-3">{appointment.notes}</span>}
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
        <dl className="mt-4 grid grid-cols-2 gap-2">
          <Stat label="Pendientes de atender" value={loading || failed || !ops ? "—" : String(ops.agent.pendingAppointments)} />
          <Stat label="Próximas citas" value={loading || failed || !ops ? "—" : String(ops.agent.scheduledAppointments)} />
        </dl>
      </Panel>

      {/* Actividad + programadas */}
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel
          title="Actividad reciente"
          subtitle="Cotizaciones, etapas y respuestas del agente"
          action={
            <Link href="/inbox" className="inline-flex items-center gap-1 text-[12px] font-medium text-text-2 hover:text-foreground">
              Bandeja <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          }
        >
          {loading ? (
            <ListSkeleton />
          ) : failed ? (
            <InlineError onRetry={() => void load()} />
          ) : ops && ops.activity.length === 0 ? (
            <EmptyState
              title="Sin actividad registrada"
              hint="Las cotizaciones, los cambios de etapa y las respuestas del agente aparecen aquí."
            />
          ) : (
            <ul className="divide-y divide-border">
              {ops?.activity.map((item) => (
                <li key={item.id}>
                  <Link
                    href={item.href}
                    className="-mx-2 flex items-start gap-3 rounded-lg px-2 py-2.5 transition-colors hover:bg-subtle"
                  >
                    <span className={cn(
                      "grid h-8 w-8 shrink-0 place-items-center rounded-lg",
                      item.kind === "agente" ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300" : item.kind === "etapa" ? "bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300" : "bg-sky-100 text-sky-900 dark:bg-sky-950/60 dark:text-sky-300"
                    )}>
                      {item.kind === "agente" ? <Sparkles className="h-4 w-4" /> : item.kind === "etapa" ? <ArrowRightLeft className="h-4 w-4" /> : <FileText className="h-4 w-4" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium">{item.title}</span>
                      {item.detail ? (
                        <span className="block truncate text-[12px] text-text-2">{item.detail}</span>
                      ) : null}
                    </span>
                    <span className="shrink-0 text-[11px] text-text-3">{timeAgo(item.at)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel
          title="Tareas programadas"
          subtitle="Tareas pendientes del módulo de Trabajo"
          action={
            <Link href="/tasks" className="inline-flex items-center gap-1 text-[12px] font-medium text-text-2 hover:text-foreground">
              Ver tareas <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          }
        >
          {loading ? (
            <ListSkeleton />
          ) : failed ? (
            <InlineError onRetry={() => void load()} />
          ) : ops && ops.scheduled.length === 0 ? (
            <EmptyState
              title="No hay tareas pendientes"
              hint="Las tareas del módulo de Trabajo aparecerán aquí cuando estén pendientes."
            />
          ) : (
            <ul className="divide-y divide-border">
              {ops?.scheduled.map((task) => (
                <li key={task.id} className="flex items-center gap-3 py-2.5">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-subtle text-text-2">
                    <ListTodo className="h-4 w-4" strokeWidth={1.8} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium">{task.title}</span>
                    <span className="block truncate text-[12px] text-text-2">
                      {[task.projectName, task.assigneeName ?? "Sin responsable", task.dueDate ? `Vence ${dateLabel(task.dueDate)}` : "Sin vencimiento"]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  <TaskStatusPill status={task.status} priority={task.priority} />
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <Panel title="Agente de IA" subtitle="Estado real de esta organización">
        {loading ? (
          <ChartSkeleton />
        ) : failed ? (
          <InlineError onRetry={() => void load()} />
        ) : ops ? (
          <AgentCard data={ops.agent} />
        ) : null}
      </Panel>
    </section>
  );
}

function Panel({
  title,
  subtitle,
  action,
  children,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-border bg-card p-5 shadow-xs">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[14px] font-semibold tracking-[-0.01em]">{title}</h3>
          {subtitle ? <p className="mt-0.5 text-[12px] text-text-2">{subtitle}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </div>
  );
}

function Metric({
  icon,
  label,
  value,
  hint,
  detail,
}: {
  icon?: React.ReactNode;
  label: string;
  value: string;
  hint: string;
  detail?: string;
}) {
  return (
    <div className="rounded-xl border border-border bg-card p-4 shadow-xs transition-shadow duration-200 hover:shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <p className="truncate text-[12px] font-medium text-text-2">{label}</p>
        {icon && <div className="flex shrink-0 items-center gap-1.5">
          <span className="grid h-7 w-7 place-items-center rounded-lg bg-subtle text-text-2">{icon}</span>
        </div>}
      </div>
      <p className="mt-2 text-[24px] font-semibold tabular-nums leading-none tracking-[-0.02em]">
        {value}
      </p>
      <p className="mt-1.5 truncate text-[11.5px] text-text-3">{hint}</p>
      {detail && <p className="mt-1 truncate text-[10.5px] text-text-3">{detail}</p>}
    </div>
  );
}

function AgentCard({ data }: { data: OpsData["agent"] }) {
  const state = !data.configured
    ? { label: "Sin configurar", tone: "warning" as const }
    : !data.enabled
      ? { label: "Apagado", tone: "neutral" as const }
      : data.disabledChannels.length > 0
        ? { label: "Activo con canales apagados", tone: "warning" as const }
        : { label: "Activo", tone: "ok" as const };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-brand-soft text-brand-text">
          <Bot className="h-5 w-5" strokeWidth={1.8} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] font-semibold">{data.name ?? "Agente de IA"}</p>
          <p className="truncate text-[12px] text-text-2">
            {data.lastAiReplyAt
              ? `Última respuesta ${timeAgo(data.lastAiReplyAt)}`
              : "Sin respuestas todavía"}
          </p>
        </div>
        <span
          className={cn(
            "shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold",
            state.tone === "ok"
              ? "bg-success-tint text-success-text"
              : state.tone === "warning"
                ? "bg-warning-tint text-warning-text"
                : "bg-subtle text-text-2"
          )}
        >
          {state.label}
        </span>
      </div>

      <dl className="grid grid-cols-2 gap-2">
        <Stat label="Conversaciones (24 h)" value={String(data.activeConversations)} />
        <Stat label="Traspasos (24 h)" value={String(data.handoffs24h)} />
        <Stat label="Respuestas IA (24 h)" value={String(data.aiReplies24h)} />
        <Stat label="Canales apagados" value={String(data.disabledChannels.length)} />
      </dl>

      {data.disabledChannels.length > 0 ? (
        <p className="flex items-start gap-1.5 rounded-lg bg-warning-tint px-2.5 py-2 text-[11.5px] text-warning-text">
          <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={2} />
          No responde en: {data.disabledChannels.join(", ")}
        </p>
      ) : null}

      <Link
        href="/agent"
        className="inline-flex items-center gap-1 text-[12px] font-semibold text-text-2 hover:text-foreground"
      >
        Configurar el agente <ArrowUpRight className="h-3.5 w-3.5" />
      </Link>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border bg-subtle px-2.5 py-2">
      <dt className="truncate text-[11px] text-text-2">{label}</dt>
      <dd className="text-[16px] font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

function TaskStatusPill({ status, priority }: { status: string; priority: string | null }) {
  const label = status === "no_empezado" ? "No empezada" : status === "pendiente" ? "Pendiente" : status;
  const priorityLabel = priority ? ` · ${priority}` : "";
  const tone = priority === "alta"
    ? "bg-danger-tint text-danger-text"
    : priority === "media"
      ? "bg-warning-tint text-warning-text"
      : priority === "baja"
        ? "bg-info-tint text-info"
        : status === "terminado"
          ? "bg-success-tint text-success-text"
          : "bg-subtle text-text-2";
  return (
    <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-semibold", tone)}>
      {label}{priorityLabel}
    </span>
  );
}

function dateLabel(value: string): string {
  return new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short" }).format(new Date(value));
}

function EmptyState({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border py-10 text-center">
      <p className="text-[13px] font-medium">{title}</p>
      <p className="mt-1 max-w-[38ch] text-[12px] text-text-2">{hint}</p>
    </div>
  );
}

function InlineError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border py-8 text-center">
      <p className="text-[13px] font-medium">No se pudo leer esta sección.</p>
      <button
        type="button"
        onClick={onRetry}
        className="rounded-lg border border-border px-3 py-1.5 text-[12px] font-semibold hover:bg-subtle"
      >
        Reintentar
      </button>
    </div>
  );
}

function ChartSkeleton() {
  return (
    <div className="animate-pulse space-y-2" aria-hidden>
      <div className="h-[210px] rounded-lg bg-subtle" />
      <div className="h-3 w-2/5 rounded bg-subtle" />
    </div>
  );
}

function ListSkeleton() {
  return (
    <div className="animate-pulse space-y-2" aria-hidden>
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-10 rounded-lg bg-subtle" />
      ))}
    </div>
  );
}

function timeAgo(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.round(diff / 60_000);
  if (min < 1) return "ahora";
  if (min < 60) return `hace ${min} min`;
  const hours = Math.round(min / 60);
  if (hours < 24) return `hace ${hours} h`;
  const days = Math.round(hours / 24);
  return days === 1 ? "ayer" : `hace ${days} d`;
}
