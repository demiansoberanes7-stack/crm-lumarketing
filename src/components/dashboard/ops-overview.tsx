"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getShared, recall, remember } from "@/lib/remembered";
import { DataFields } from "@/components/ui/data-fields";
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
import { FOLLOW_UP_SAVED } from "@/lib/outcomes";
import { cn } from "@/lib/utils";
import { dashboardCurrencyValue, type DashboardCurrency } from "./currency-context";
import { Metric, Panel } from "./overview-ui";
import { MountainChart } from "./lazy-charts";
import { bucketLabel } from "./series";

/**
 * Inicio al estilo panel de operaciones.
 *
 * La composición —tarjetas blancas sobre lienzo, métricas arriba, gráfico
 * ancho con panel lateral, y actividad/programadas abajo— viene de la
 * referencia; los números vienen de `/api/dashboard` y `/api/dashboard/ops`.
 * Lo que no existe en el backend (estado «running» del agente, actividad por
 * hora) no se dibuja como si existiera: se declara ausente.
 */

export const opsUrl = (period: string, advisor: string) => `/api/dashboard/ops?${new URLSearchParams({ period, ...(advisor ? { asesor: advisor } : {}) })}`;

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
  concluida: "Concluida",
  no_show: "No se realizó",
  cancelada: "Cancelada",
};

// Fondo sólido con icono y texto en blanco, igual en ambos temas. Sin `dark:`: esa
// variante sigue al sistema del teléfono, no al tema elegido en el CRM.
const APPOINTMENT_STATUS_CLASS: Record<string, string> = {
  agendada: "bg-blue-700 text-white",
  realizada: "bg-green-700 text-white",
  concluida: "bg-slate-700 text-white",
  no_show: "bg-red-700 text-white",
  cancelada: "bg-red-700 text-white",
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
  tarea: "bg-violet-700 text-white",
  cita: "bg-blue-700 text-white",
  alianza: "bg-emerald-700 text-white",
  deuda: "bg-amber-700 text-white",
  capacitacion: "bg-purple-700 text-white",
  pago_servicio: "bg-teal-700 text-white",
  bloqueo: "bg-slate-700 text-white",
};

export function OpsOverview({
  period,
  advisor = "",
  wholeTeam = true,
  kpis,
  userName,
  currency = "MXN",
  usdMxnRate = null,
}: {
  period: string;
  /** Asesor elegido en el filtro; vacío = el alcance propio de la sesión. */
  advisor?: string;
  /** false: los números son de una sola persona, sin gastos del negocio. */
  wholeTeam?: boolean;
  kpis: OverviewKpis;
  userName: string;
  currency?: DashboardCurrency;
  usdMxnRate?: number | null;
}) {
  const [ops, setOps] = useState<OpsData | null>(() => (period === "30d" && !advisor ? recall<OpsData>("dashboard-ops") ?? null : null));
  const [loading, setLoading] = useState(!ops);
  const shown = useRef(ops !== null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      // Lo de la última visita se queda a la vista mientras llega lo actual.
      if (!shown.current) setLoading(true);
      shown.current = false;
      setFailed(false);
      try {
        const json = await getShared<OpsData>(opsUrl(period, advisor));
        if (signal?.aborted) return;
        if (!json) throw new Error("ops_failed");
        setOps(json);
        if (period === "30d" && !advisor) remember("dashboard-ops", json);
      } catch {
        // Un fallo de lectura no es «no hay actividad»: se dice y se reintenta.
        if (!signal?.aborted) setFailed(true);
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [period, advisor]
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    const saved = () => void load(controller.signal);
    window.addEventListener(FOLLOW_UP_SAVED, saved);
    return () => { controller.abort(); window.removeEventListener(FOLLOW_UP_SAVED, saved); };
  }, [load]);

  const firstName = userName.trim().split(/\s+/)[0] ?? userName;
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Buenos días" : hour < 19 ? "Buenas tardes" : "Buenas noches";
  const today = new Intl.DateTimeFormat("es-MX", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date());

  return (
    <section className="space-y-4">
      {/* Bienvenida: contexto, no un saludo vacío. */}
      <div className="flex flex-wrap items-end justify-between gap-3 px-1">
        <div className="min-w-0">
          <p className="kicker" suppressHydrationWarning>{today}</p>
          <h2
            className="mt-1 text-[24px] font-bold leading-tight tracking-[-0.02em] sm:text-[30px]"
            suppressHydrationWarning
          >
            {greeting}, <span className="capitalize">{firstName}</span>
          </h2>
          <p className="mt-1 text-[14px] leading-snug text-text-2">
            {ops
              ? <>En las últimas 24 h: <strong className="text-foreground">{ops.agent.aiReplies24h}</strong> respuestas del agente y <strong className="text-foreground">{ops.agent.manualReplies24h}</strong> del equipo.</>
              : "Resumen de las últimas 24 horas."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full border border-border bg-background px-3 py-1.5 text-[13px] text-text-2">
            <strong className="text-foreground">{kpis.activeConversations}</strong> {kpis.activeConversations === 1 ? "conversación" : "conversaciones"}
          </span>
          <span
            className={cn(
              "rounded-full px-3 py-1.5 text-[13px] font-semibold",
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
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4" data-dashboard-metrics>
        <Metric
          icon={<MessagesSquare className="h-4 w-4" />}
          label="Mensajes sin abrir"
          value={String(kpis.unreadMessages)}
          hint="en la Bandeja"
        />
        <Metric
          icon={<Inbox className="h-4 w-4" />}
          label="Prospectos nuevos"
          value={String(kpis.newProspects)}
          hint="en el período"
        />
        <Metric
          icon={<ListTodo className="h-4 w-4" />}
          wide
          label="Tareas sin concluir"
          value={String(kpis.unfinishedTasks)}
          hint="en proyectos activos"
        />
        <Metric
          wide
          label="Ingresos registrados"
          value={dashboardCurrencyValue(kpis.grossIncome, currency, usdMxnRate)}
          hint={!wholeTeam ? "pagos de sus clientes en el período" : <DataFields items={[{ label: "Egresos", value: dashboardCurrencyValue(kpis.grossExpenses, currency, usdMxnRate) }, { label: "Neto", value: dashboardCurrencyValue(kpis.netIncome, currency, usdMxnRate) }]} />}
          detail={`${kpis.incomeCount} ${kpis.incomeCount === 1 ? "ingreso registrado" : "ingresos registrados"}`}
        />
      </div>

      <Panel title="Mensajes por día" subtitle="Recibidos, respondidos por el equipo y por el agente de IA">
        {loading ? (
          <ChartSkeleton />
        ) : failed ? (
          <InlineError onRetry={() => void load()} />
        ) : ops?.series.some((point) => point.inbound + point.manual + point.ai > 0) ? (
          <MountainChart
            data={ops.series.map((point) => ({ ...point, fecha: bucketLabel(point.day) }))}
            xKey="fecha"
            series={[
              { key: "inbound", label: "Recibidos" },
              { key: "manual", label: "Equipo" },
              { key: "ai", label: "Agente de IA" },
            ]}
          />
        ) : (
          <EmptyState title="Sin mensajes en el período" hint="Aquí verás cuántos mensajes llegan y cuántos se responden cada día." />
        )}
      </Panel>

      {/* Historial de citas reemplaza el gráfico sin actividad del agente. */}
      <Panel
        title="Historial de citas"
        subtitle="Primero las próximas, de la más cercana en adelante; después las más recientes"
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
                const date = new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", year: "numeric", timeZone: ops.timezone }).format(scheduledAt);
                const time = new Intl.DateTimeFormat("es-MX", { hour: "2-digit", minute: "2-digit", timeZone: ops.timezone }).format(scheduledAt);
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
                        <span className="text-[14px] font-semibold">{appointment.title}</span>
                        <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", statusClass)}>{status}</span>
                      </span>
                      <span className="mt-1 flex flex-wrap items-center gap-1.5 text-[12px] font-medium text-text-2"><span>{date} · {time}</span><span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", activityTypeClass)}>{activityType}</span></span>
                      {appointment.contactName || appointment.assigneeName || appointment.location ? (
                        <DataFields layout="lines" className="mt-1" items={[
                          appointment.contactName && { label: "Contacto", value: appointment.contactName },
                          appointment.assigneeName && { label: "Responsable", value: appointment.assigneeName },
                          appointment.location && { label: "Lugar", value: appointment.location },
                        ]} />
                      ) : <span className="mt-0.5 block text-[12.5px] text-text-2">Sin contacto, responsable o ubicación adicional</span>}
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

      <Panel title="Seguimiento de citas y tareas" subtitle="En qué terminó lo que tocaba en el período">
        {loading ? <ListSkeleton /> : failed ? <InlineError onRetry={() => void load()} /> : ops ? <FollowUpTable data={ops.followUps} /> : null}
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
                      item.kind === "agente" ? "bg-green-700 text-white" : item.kind === "etapa" ? "bg-amber-700 text-white" : "bg-blue-700 text-white"
                    )}>
                      {item.kind === "agente" ? <Sparkles className="h-4 w-4" /> : item.kind === "etapa" ? <ArrowRightLeft className="h-4 w-4" /> : <FileText className="h-4 w-4" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-semibold">{item.title}</span>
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
            <Link href="/tareas" className="inline-flex items-center gap-1 text-[12px] font-medium text-text-2 hover:text-foreground">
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
                    <span className="block truncate text-[14px] font-semibold">{task.title}</span>
                    <DataFields layout="lines" className="mt-0.5" items={[
                      task.projectName && { label: "Proyecto", value: task.projectName },
                      { label: "Responsable", value: task.assigneeName ?? "Sin responsable" },
                      { label: "Vence", value: task.dueDate ? dateLabel(task.dueDate) : "Sin vencimiento" },
                    ]} />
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

const FOLLOW_UP_ROWS: { key: keyof OpsData["followUps"]["citas"]; label: string }[] = [
  { key: "hechas", label: "Se hicieron" },
  { key: "reagendadas", label: "Se reagendaron" },
  { key: "concluidas", label: "Se dieron por concluidas" },
  { key: "noRealizadas", label: "No se realizaron" },
  { key: "sinActualizar", label: "Sin actualizar" },
];

function FollowUpTable({ data }: { data: OpsData["followUps"] }) {
  return (
    <table data-follow-up-metrics className="w-full text-[14px]">
      <thead>
        <tr className="text-[12.5px] text-text-2">
          <th scope="col" className="pb-2 text-left font-medium">Resultado</th>
          <th scope="col" className="w-20 pb-2 text-right font-medium">Citas</th>
          <th scope="col" className="w-20 pb-2 text-right font-medium">Tareas</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-border border-t border-border">
        {FOLLOW_UP_ROWS.map(({ key, label }) => (
          <tr key={key} data-row={key}>
            <th scope="row" className="py-2.5 text-left font-medium">{label}</th>
            <td className="py-2.5 text-right font-bold tabular-nums">{data.citas[key]}</td>
            <td className="py-2.5 text-right font-bold tabular-nums">{data.tareas[key]}</td>
          </tr>
        ))}
      </tbody>
    </table>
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
      <dt className="text-[12.5px] leading-tight text-text-2">{label}</dt>
      <dd className="mt-0.5 text-[18px] font-bold tabular-nums">{value}</dd>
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
    <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11.5px] font-semibold", tone)}>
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
      <div className="h-[304px] rounded-lg bg-subtle" />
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
