"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Activity, Cpu, Database, RefreshCw, Timer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LoadError } from "@/components/load-error";
import { AdminOperationsPanel } from "@/components/settings/admin-operations-panel";
import { DataLeftoversPanel } from "@/components/settings/data-leftovers-panel";
import { StoragePanel } from "@/components/settings/storage-panel";
import { Loading } from "@/components/ui/loading";

type RouteMetric = { route: string; requests: number; errors: number; clientErrors: number; errorRate: number; averageMs: number | null; p50Ms: number | null; p90Ms: number | null; p95Ms: number | null; p99Ms: number | null; maxMs: number | null };
type MetricSummary = Omit<RouteMetric, "route">;
type UserMetric = { userKey: string; requests: number; errors: number; errorRate: number; p50Ms: number | null; p95Ms: number | null; maxMs: number | null };
type TenantMetric = { tenantKey: string; organizationName: string; requests: number; errors: number; errorRate: number; p50Ms: number | null; p95Ms: number | null; maxMs: number | null };
type Snapshot = {
  generatedAt: string;
  windowMs: number;
  sampleCapacity: number;
  sampleCount: number;
  process: { uptimeSeconds: number; rssBytes: number; heapUsedBytes: number; heapTotalBytes: number; externalBytes: number; eventLoopUtilization: number };
  summary: MetricSummary;
  database: { status: "available" | "unavailable"; latencyMs: number | null; checkedAt: string; failureCode: string | null };
  diagnostics: { available: boolean; unresolvedErrors: number | null };
  routes: RouteMetric[];
  users: UserMetric[];
  tenants: TenantMetric[];
  slowestRequests: Array<{ at: string; route: string; status: number; durationMs: number; tenantKey: string | null; userKey: string | null }>;
  scope: string;
  requestsPerMinute: number;
  connections: { state: string | null; total: number }[] | null;
  slowQueries: { query: string; calls: number; meanMs: number; totalMs: number }[] | null;
  runtime: { cpu: number | null; loopP99Ms: number | null; peakRssBytes: number | null; heapGrowthMbPerHour: number | null; minutes: number };
  alerts: { key: string; text: string; level: "warning" | "critical" }[];
};

function bytes(value: number): string {
  const units = ["B", "KB", "MB", "GB"];
  let n = value;
  let unit = 0;
  while (n >= 1024 && unit < units.length - 1) {
    n /= 1024;
    unit += 1;
  }
  return `${n.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}

function duration(value: number | null): string {
  return value === null ? "—" : `${value.toFixed(1)} ms`;
}

function uptime(seconds: number): string {
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3_600);
  const minutes = Math.floor((seconds % 3_600) / 60);
  return days ? `${days} d ${hours} h` : `${hours} h ${minutes} min`;
}

export function PerformanceDashboard() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const refresh = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch("/api/admin/performance?minutes=15", { cache: "no-store", signal });
      if (!response.ok) throw new Error("No se pudo consultar el panel.");
      setSnapshot(await response.json() as Snapshot);
      setError("");
    } catch (cause) {
      if (!signal?.aborted) setError(cause instanceof Error ? cause.message : "Error de conexión.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | null = null;
    const poll = async () => {
      if (!active) return;
      controller = new AbortController();
      await refresh(controller.signal);
      if (active) timer = setTimeout(poll, 15_000);
    };
    void poll();
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      controller?.abort();
    };
  }, [refresh]);

  if (error && !snapshot) {
    return <LoadError message="No se pudo abrir el panel de rendimiento." detail={error} onRetry={() => { setLoading(true); void refresh(); }} />;
  }

  const process = snapshot?.process;
  const alerts = snapshot ? [
    ...snapshot.alerts,
    ...(snapshot.database.status === "unavailable"
      ? [{ key: "database", text: "No respondió la comprobación PostgreSQL (SELECT 1).", level: "critical" as const }]
      : []),
    ...(snapshot.summary.errors > 0
      ? [{ key: "http-5xx", text: `${snapshot.summary.errors} respuesta(s) HTTP 5xx observada(s) en la ventana.`, level: "warning" as const }]
      : []),
    ...(snapshot.diagnostics.available && (snapshot.diagnostics.unresolvedErrors ?? 0) > 0
      ? [{ key: "diagnostics", text: `${snapshot.diagnostics.unresolvedErrors} error(es) de diagnóstico sin resolver en la ventana.`, level: "warning" as const }]
      : []),
  ] : [];
  return (
    <div className="min-w-0 space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Operación de instancia · solo desarrollador</p>
          <h2 className="mt-1 text-2xl font-semibold">Rendimiento y recursos</h2>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">Ventana de 15 minutos; peticiones registradas por los handlers API instrumentados en este proceso. No agrega réplicas ni recursos del host. Identificadores de usuario y tenant se muestran como huellas irreversibles.</p>
        </div>
        <Button variant="outline" disabled={loading} onClick={() => { setLoading(true); void refresh(); }}>
          <RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Actualizar
        </Button>
        <Link href="/settings/roles" className="inline-flex items-center rounded-md border px-3 py-2 text-sm font-medium hover:bg-accent">
          Control SaaS / negocios
        </Link>
      </header>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {snapshot && process ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <Card><CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-sm"><Activity className="h-4 w-4" />Errores HTTP 5xx</CardTitle></CardHeader><CardContent className="text-2xl font-semibold">{snapshot.summary.errors}<p className="mt-1 text-xs font-normal text-muted-foreground">{(snapshot.summary.errorRate * 100).toFixed(1)}% de {snapshot.summary.requests.toLocaleString("es-MX")} peticiones</p></CardContent></Card>
            <Card><CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-sm"><Activity className="h-4 w-4" />Solicitudes muestreadas</CardTitle></CardHeader><CardContent className="text-2xl font-semibold">{snapshot.sampleCount.toLocaleString("es-MX")}<span className="ml-2 text-xs font-normal text-muted-foreground">/ {snapshot.sampleCapacity.toLocaleString("es-MX" )}</span></CardContent></Card>
            <Card><CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-sm"><Cpu className="h-4 w-4" />Memoria del proceso</CardTitle></CardHeader><CardContent className="text-2xl font-semibold">{bytes(process.rssBytes)}<p className="mt-1 text-xs font-normal text-muted-foreground">Heap {bytes(process.heapUsedBytes)} / {bytes(process.heapTotalBytes)}</p></CardContent></Card>
            <Card><CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-sm"><Timer className="h-4 w-4" />Event loop / uptime</CardTitle></CardHeader><CardContent className="text-2xl font-semibold">{(process.eventLoopUtilization * 100).toFixed(1)}%<p className="mt-1 text-xs font-normal text-muted-foreground">Uptime {uptime(process.uptimeSeconds)}</p></CardContent></Card>
            <Card><CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-sm"><Database className="h-4 w-4" />Memoria externa</CardTitle></CardHeader><CardContent className="text-2xl font-semibold">{bytes(process.externalBytes)}<p className="mt-1 text-xs font-normal text-muted-foreground">Métrica del proceso Node</p></CardContent></Card>
          </div>
          <Card>
            <CardHeader><CardTitle>Latencia y carga</CardTitle></CardHeader>
            <CardContent>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-4">
                {([
                  ["Promedio", duration(snapshot.summary.averageMs)],
                  ["p50", duration(snapshot.summary.p50Ms)],
                  ["p90", duration(snapshot.summary.p90Ms)],
                  ["p95", duration(snapshot.summary.p95Ms)],
                  ["p99", duration(snapshot.summary.p99Ms)],
                  ["Solicitudes por minuto", snapshot.requestsPerMinute.toLocaleString("es-MX")],
                  ["Errores 4xx", snapshot.summary.clientErrors.toLocaleString("es-MX")],
                  ["CPU, último minuto", snapshot.runtime.cpu === null ? "—" : `${(snapshot.runtime.cpu * 100).toFixed(1)}%`],
                  ["Pausa más larga (p99)", duration(snapshot.runtime.loopP99Ms)],
                  ["RAM máxima", snapshot.runtime.peakRssBytes === null ? "—" : bytes(snapshot.runtime.peakRssBytes)],
                  ["Crecimiento de memoria", snapshot.runtime.heapGrowthMbPerHour === null ? "Tras 1 h de uso" : `${snapshot.runtime.heapGrowthMbPerHour} MB/h`],
                  ["Conexiones a la base", snapshot.connections === null ? "—" : String(snapshot.connections.reduce((sum, item) => sum + item.total, 0))],
                ] as const).map(([name, value]) => <div key={name}><dt className="text-xs text-muted-foreground">{name}</dt><dd className="font-semibold tabular-nums">{value}</dd></div>)}
              </dl>
            </CardContent>
          </Card>
          <section className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0" aria-label="Estado de servicios y alertas">
            <Card>
              <CardHeader><CardTitle>Base de datos</CardTitle></CardHeader>
              <CardContent className="space-y-2 text-sm">
                <p className={snapshot.database.status === "available" ? "text-success-text" : "text-danger-text"}>
                  {snapshot.database.status === "available" ? "Disponible" : "Sin respuesta"}
                </p>
                <p className="text-muted-foreground">
                  {snapshot.database.latencyMs === null ? "SELECT 1 sin tiempo medible" : `SELECT 1 · ${snapshot.database.latencyMs.toFixed(2)} ms`}
                </p>
                <p className="text-xs text-muted-foreground">Última comprobación: {new Date(snapshot.database.checkedAt).toLocaleTimeString("es-MX")}. No se informan conexiones ni capacidad del servidor PostgreSQL.</p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>Alertas observadas</CardTitle></CardHeader>
              <CardContent className="space-y-2 text-sm" aria-live="polite">
                {alerts.length ? alerts.map((alert) => (
                  <p key={alert.key} className={alert.level === "critical" ? "text-danger-text" : "text-warning-text"}>{alert.text}</p>
                )) : <p className="text-muted-foreground">No se observaron errores HTTP 5xx ni fallos en la comprobación de base de datos durante la ventana.</p>}
                {!snapshot.diagnostics.available && <p className="text-xs text-muted-foreground">Los errores diagnósticos no están disponibles; no se interpretan como cero errores.</p>}
              </CardContent>
            </Card>
          </section>
          <section className="grid grid-cols-1 gap-4 xl:grid-cols-2 [&>*]:min-w-0">
            <Card><CardHeader><CardTitle>Rutas lentas (p95)</CardTitle></CardHeader><CardContent className="overflow-x-auto"><table className="w-full min-w-[560px] text-left text-sm"><thead><tr className="border-b text-xs text-muted-foreground"><th className="p-2">Ruta</th><th className="p-2">Requests</th><th className="p-2">p50</th><th className="p-2">p95</th><th className="p-2">5xx</th></tr></thead><tbody>{snapshot.routes.map((row) => <tr key={row.route} className="border-b last:border-0"><td className="p-2 font-mono text-xs">{row.route}</td><td className="p-2">{row.requests}</td><td className="p-2">{duration(row.p50Ms)}</td><td className="p-2">{duration(row.p95Ms)}</td><td className="p-2">{row.errors} ({(row.errorRate * 100).toFixed(1)}%)</td></tr>)}</tbody></table>{snapshot.routes.length === 0 && <p className="py-4 text-sm text-muted-foreground">Aún no hay suficientes solicitudes en esta instancia.</p>}</CardContent></Card>
            <Card><CardHeader><CardTitle>Latencia por usuario (huella anónima)</CardTitle></CardHeader><CardContent className="overflow-x-auto"><table className="w-full min-w-[420px] text-left text-sm"><thead><tr className="border-b text-xs text-muted-foreground"><th className="p-2">Huella</th><th className="p-2">Requests</th><th className="p-2">p95</th><th className="p-2">5xx</th></tr></thead><tbody>{snapshot.users.map((row) => <tr key={row.userKey} className="border-b last:border-0"><td className="p-2 font-mono text-xs">{row.userKey}</td><td className="p-2">{row.requests}</td><td className="p-2">{duration(row.p95Ms)}</td><td className="p-2">{row.errors}</td></tr>)}</tbody></table>{snapshot.users.length === 0 && <p className="py-4 text-sm text-muted-foreground">Aún no hay solicitudes autenticadas en la ventana.</p>}</CardContent></Card>
            <Card><CardHeader><CardTitle>Latencia y errores por instancia</CardTitle></CardHeader><CardContent className="overflow-x-auto"><table className="w-full min-w-[500px] text-left text-sm"><thead><tr className="border-b text-xs text-muted-foreground"><th className="p-2">Instancia</th><th className="p-2">Requests</th><th className="p-2">p95</th><th className="p-2">5xx</th></tr></thead><tbody>{snapshot.tenants.map((row) => <tr key={row.tenantKey} className="border-b last:border-0"><td className="p-2"><span className="block truncate">{row.organizationName}</span><span className="font-mono text-[10px] text-muted-foreground">{row.tenantKey}</span></td><td className="p-2">{row.requests}</td><td className="p-2">{duration(row.p95Ms)}</td><td className="p-2">{row.errors} ({(row.errorRate * 100).toFixed(1)}%)</td></tr>)}</tbody></table>{snapshot.tenants.length === 0 && <p className="py-4 text-sm text-muted-foreground">Aún no hay solicitudes de tenants en la ventana.</p>}</CardContent></Card>
          </section>
          <Card><CardHeader><CardTitle>Solicitudes más lentas</CardTitle></CardHeader><CardContent className="overflow-x-auto"><table className="w-full min-w-[600px] text-left text-sm"><thead><tr className="border-b text-xs text-muted-foreground"><th className="p-2">Hora</th><th className="p-2">Ruta</th><th className="p-2">Duración</th><th className="p-2">Status</th><th className="p-2">Tenant</th><th className="p-2">Usuario</th></tr></thead><tbody>{snapshot.slowestRequests.map((row, index) => <tr key={`${row.at}-${index}`} className="border-b last:border-0"><td className="whitespace-nowrap p-2">{new Date(row.at).toLocaleTimeString("es-MX")}</td><td className="p-2 font-mono text-xs">{row.route}</td><td className="p-2">{duration(row.durationMs)}</td><td className="p-2">{row.status}</td><td className="p-2 font-mono text-xs">{row.tenantKey ?? "—"}</td><td className="p-2 font-mono text-xs">{row.userKey ?? "—"}</td></tr>)}</tbody></table></CardContent></Card>
          {snapshot.slowQueries && snapshot.slowQueries.length > 0 && (
            <Card><CardHeader><CardTitle>Consultas más lentas</CardTitle></CardHeader><CardContent className="overflow-x-auto"><table className="w-full min-w-[560px] text-left text-sm"><thead><tr className="border-b text-xs text-muted-foreground"><th className="p-2">Consulta</th><th className="p-2">Veces</th><th className="p-2">Promedio</th></tr></thead><tbody>{snapshot.slowQueries.map((row, index) => <tr key={index} className="border-b last:border-0"><td className="max-w-md truncate p-2 font-mono text-xs" title={row.query}>{row.query}</td><td className="p-2">{row.calls.toLocaleString("es-MX")}</td><td className="p-2">{duration(row.meanMs)}</td></tr>)}</tbody></table></CardContent></Card>
          )}
          <StoragePanel />
          <DataLeftoversPanel />
          <AdminOperationsPanel />
          <p className="text-xs text-muted-foreground">{snapshot.scope} Última actualización: {new Date(snapshot.generatedAt).toLocaleTimeString("es-MX")}.</p>
        </>
      ) : <Loading kind="form" rows={4} label="Cargando métricas…" />}
    </div>
  );
}
