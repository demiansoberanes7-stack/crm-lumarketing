import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { PROVIDERS, providerDefinition, type ProviderId } from "@/lib/providers/catalog";
import { incidentState, sortIncidents, type Incident, type Monitor, type QueueRow, type Severity } from "@/lib/providers/monitor";
import { EVENTS, type EventType } from "@/lib/notifications/catalog";
import { unreadableIntegrations } from "@/server/integrations";
import { workersSnapshot } from "@/server/worker-health";
import { AUTH_RATE_LIMIT } from "@/lib/rate-limit";
import { providerSnapshots } from "./health";

/** Colas durables de PostgreSQL. `due`: desde cuándo le tocaba a cada fila. */
const QUEUES = [
  { id: "entrantes", label: "Mensajes que llegan", table: "inbound_webhook_event", due: "run_at" },
  { id: "agente", label: "Respuestas del agente", table: "agent_turn", due: "run_at" },
  { id: "voz", label: "Notas de voz por transcribir", table: "voice_transcription", due: "run_at" },
  { id: "automatizaciones", label: "Automatizaciones", table: "automation_execution", due: "scheduled_at" },
  { id: "campanas", label: "Envíos masivos", table: "broadcast_recipient", due: "scheduled_at" },
  { id: "webhooks", label: "Webhooks de salida", table: "outbound_delivery", due: "coalesce(next_retry_at, created_at)" },
  { id: "avisos", label: "Avisos por correo y teléfono", table: "notification_delivery", due: "next_attempt_at" },
  { id: "eventos", label: "Eventos por revisar", table: "app_event", due: "run_at" },
] as const;

/** Más de esto esperando turno ya no es normal: cada tarea pasa a lo mucho cada minuto. */
const LATE = "10 minutes";

export async function queueDepths(): Promise<QueueRow[]> {
  const rows = await getDb().execute(sql.join(QUEUES.map(({ id, table, due }) => {
    const at = sql.raw(due);
    const waiting = sql`lower(status) in ('queued', 'pending', 'retrying')`;
    const late = sql`${waiting} and ${at} < (now() at time zone 'UTC') - ${LATE}::interval`;
    return sql`select ${id}::text as id, count(*) filter (where ${waiting})::int as waiting, count(*) filter (where ${late})::int as late,
      count(*) filter (where lower(status) = 'failed' and ${at} > (now() at time zone 'UTC') - interval '24 hours')::int as failed,
      to_char(min(${at}) filter (where ${late}), 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as oldest from ${sql.identifier(table)}`;
  }), sql` union all `)) as unknown as { id: string; waiting: number; late: number; failed: number; oldest: string | null }[];
  const byId = new Map([...rows].map((row) => [row.id, row]));
  return QUEUES.map(({ id, label }) => {
    const row = byId.get(id);
    return { id, label, waiting: row?.waiting ?? 0, late: row?.late ?? 0, failedToday: row?.failed ?? 0, oldestLateAt: row?.oldest ?? null };
  });
}

type Advice = { impact: string; action: string; href: string | null };
/** Eventos que cuentan como incidente, con lo que significan para quien opera. */
const ADVICE: Partial<Record<EventType, Advice>> = {
  "backup.failed": { impact: "No hay una copia reciente para recuperar los datos.", action: "Revisa la conexión y el espacio, y vuelve a lanzar el respaldo.", href: "/settings/performance" },
  "system.worker_stopped": { impact: "Esa tarea no se está haciendo: lo que le toca se queda esperando en su cola.", action: "Reinicia la aplicación desde el hosting. Lo pendiente se retoma solo.", href: "/settings/diagnostics" },
  "system.error": { impact: "Alguna pantalla o acción falló para quien la usaba.", action: "Abre Diagnóstico y busca la ruta que se repite.", href: "/settings/diagnostics" },
  "connection.failed": { impact: "Ese canal no envía o no recibe.", action: "Vuelve a conectar la cuenta en Conexiones.", href: "/settings/connections" },
  "webhook.failed": { impact: "Otro sistema dejó de recibir lo que pasa en el CRM.", action: "Revisa que la dirección de destino responda.", href: "/settings/webhooks" },
  "automation.failed": { impact: "Un seguimiento automático no salió.", action: "Abre Automatizaciones y revisa la regla.", href: "/automations" },
  "ai.failed": { impact: "La IA no contestó una conversación; la tiene que atender una persona.", action: "Revisa la clave y el saldo, o activa la IA de respaldo.", href: "/settings/agent" },
};
const INCIDENT_TYPES = [...Object.keys(ADVICE), "provider.down"] as EventType[];

const isProvider = (id: string): id is ProviderId => id in PROVIDERS;

type EventGroup = { type: EventType; subject: string | null; severity: Severity; count: number; first: string; last: string; recovered: boolean };

async function eventIncidents(now: number, stopped: Set<string>, working: Set<string>): Promise<Incident[]> {
  // Los que hablan de un registro suelto se juntan por tipo; los de un servicio o tarea, por cuál.
  const rows = (await getDb().execute(sql`
    with recent as (
      select type, severity, created_at, case when type in ('system.error', 'ai.failed', 'automation.failed', 'webhook.failed') then null else subject_id end as subject
      from app_event where type in (${sql.join([...INCIDENT_TYPES, "provider.recovered"].map((type) => sql`${type}`), sql`, `)}) and created_at > (now() at time zone 'UTC') - interval '7 days'
    ), groups as (
      select type, subject, max(severity) as severity, count(*)::int as count, min(created_at) as first_at, max(created_at) as last_at from recent group by type, subject
    )
    select g.type, g.subject, g.severity, g.count, to_char(g.first_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as first, to_char(g.last_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as last,
      coalesce(r.last_at >= g.last_at, false) as recovered
    from groups g left join groups r on g.type = 'provider.down' and r.type = 'provider.recovered' and r.subject = g.subject
    where g.type <> 'provider.recovered'`)) as unknown as EventGroup[];
  return [...rows].map((row) => {
    const provider = row.type === "provider.down" && row.subject && isProvider(row.subject) ? providerDefinition(row.subject) : null;
    const advice: Advice = provider
      ? { impact: provider.impact, action: provider.action, href: provider.settings }
      : ADVICE[row.type] ?? { impact: "", action: "", href: null };
    let state = incidentState(Date.parse(row.last), now);
    if (row.type === "provider.down" && (row.recovered || (row.subject && working.has(row.subject)))) state = "resuelto";
    if (row.type === "system.worker_stopped" && row.subject) state = stopped.has(row.subject) ? "abierto" : "resuelto";
    return {
      key: `${row.type}:${row.subject ?? ""}`, service: provider?.label ?? (row.subject || EVENTS[row.type].label),
      description: EVENTS[row.type].label, severity: row.severity, ...advice, firstAt: row.first, lastAt: row.last, count: row.count, state,
    };
  });
}

/** Una conexión cifrada con otra llave no avisa sola: simplemente deja de funcionar. */
async function unreadableIncidents(): Promise<Incident[]> {
  const rows = await unreadableIntegrations();
  if (!rows.length) return [];
  const names = await getDb().execute(sql`select id, name from organization`) as unknown as { id: string; name: string }[];
  const nameOf = new Map([...names].map((row) => [row.id, row.name]));
  return rows.map((row) => ({
    key: `unreadable:${row.organizationId}:${row.provider}`,
    service: `${row.provider === "automation_rules" ? "Reglas de automatización" : `Conexión ${row.provider.replaceAll("_", " ")}`} de ${nameOf.get(row.organizationId) ?? "un negocio"}`,
    description: "Los datos guardados no se pueden abrir con la llave actual", severity: "alta" as const,
    impact: row.provider === "automation_rules" ? "Las automatizaciones de ese negocio no corren." : "Esa conexión se comporta como si no estuviera configurada.",
    action: row.provider === "automation_rules" ? "Entra a Automatizaciones con ese negocio y vuelve a guardar las reglas." : "Vuelve a guardar la conexión en ese negocio.",
    href: row.provider === "automation_rules" ? "/automations" : "/settings/connections",
    firstAt: row.updatedAt.toISOString(), lastAt: row.updatedAt.toISOString(), count: 1, state: "abierto" as const,
  }));
}

async function signInFailures(): Promise<Monitor["signIn"]> {
  const [row] = await getDb().execute(sql`select coalesce(sum(count), 0)::int as attempts, count(*) filter (where count > ${AUTH_RATE_LIMIT.max})::int as blocked
    from rate_limit_bucket where key like '/sign-in/email:%' and expires_at > (now() at time zone 'UTC')`) as unknown as { attempts: number; blocked: number }[];
  return { attempts: row?.attempts ?? 0, blocked: row?.blocked ?? 0 };
}

/** Cada parte se lee por separado: si una falla, el panel muestra las demás. Es justo cuando más se necesita. */
export async function readMonitor(now = Date.now()): Promise<Monitor> {
  const startedAt = performance.now();
  const ok = await getDb().execute(sql`select 1`).then(() => true, () => false);
  const latencyMs = ok ? Number((performance.now() - startedAt).toFixed(1)) : null;
  const snapshots = providerSnapshots();
  const workers = workersSnapshot(now);
  const stopped = new Set(workers.filter((worker) => worker.stopped).map((worker) => worker.label));
  const working = new Set<string>(snapshots.filter(({ state }) => state === "disponible").map(({ id }) => id));
  // `null` no es «sin incidentes»: el panel dice que no pudo leerlos.
  const none = (error: unknown) => { console.error("[servicios] no se pudo leer una parte del panel:", error); return null; };
  const [queues, events, unreadable, signIn] = ok
    ? await Promise.all([queueDepths().catch(none), eventIncidents(now, stopped, working).catch(none), unreadableIncidents().catch(none), signInFailures().catch(none)])
    : [null, null, null, null];
  const incidents = [...(unreadable ?? []), ...(events ?? [])];
  const at = new Date(now).toISOString();
  if (!ok) {
    incidents.push({ key: "database", service: "Base de datos", description: "La base no contesta", severity: "critica", impact: "Nadie puede usar el CRM.", action: "Revisa el estado del proyecto en el panel de la base de datos.", href: null, firstAt: at, lastAt: at, count: 1, state: "abierto" });
  }
  for (const queue of queues ?? []) {
    if (!queue.late || !queue.oldestLateAt) continue;
    incidents.push({ key: `queue:${queue.id}`, service: queue.label, description: `${queue.late} en espera desde hace más de 10 minutos`, severity: "alta", impact: "Lo que está en la fila va a llegar tarde. No se pierde.", action: "Si la fila sigue creciendo, reinicia la aplicación desde el hosting.", href: null, firstAt: queue.oldestLateAt, lastAt: at, count: queue.late, state: "abierto" });
  }
  return {
    checkedAt: at, uptimeSeconds: Math.round(process.uptime()), memoryBytes: process.memoryUsage().rss,
    database: { ok, latencyMs },
    providers: snapshots.map(({ id, state, total, failures, p50Ms, p95Ms, lastOkAt, lastFailureAt }) => {
      const { label, category, impact, action, contingency, alternatives, settings } = providerDefinition(id);
      return { id, label, category, state, total, failures, p50Ms, p95Ms, lastOkAt, lastFailureAt, impact, action, contingency, alternatives, settings };
    }),
    queues, workers, signIn, incidents: sortIncidents(incidents), incidentsComplete: Boolean(ok && queues && events && unreadable),
  };
}
