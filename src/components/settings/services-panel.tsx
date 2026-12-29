"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, RefreshCw, TriangleAlert } from "lucide-react";
import { LoadError } from "@/components/load-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DataFields } from "@/components/ui/data-fields";
import { Loading } from "@/components/ui/loading";
import { CONTINGENCY_LABELS, PROVIDER_CATEGORIES, PROVIDER_STATES, type ProviderCategory } from "@/lib/providers/catalog";
import type { Incident, IncidentState, Monitor, ProviderRow, Severity } from "@/lib/providers/monitor";

const TONES = {
  success: "border-success-soft bg-success-tint text-success-text",
  warning: "border-warning-soft bg-warning-tint text-warning-text",
  danger: "border-danger-soft bg-danger-tint text-danger-text",
  neutral: "border-border bg-subtle text-text-2",
} as const;
const INCIDENT: Record<IncidentState, { label: string; tone: keyof typeof TONES }> = {
  abierto: { label: "Abierto", tone: "danger" },
  en_observacion: { label: "En observación", tone: "warning" },
  resuelto: { label: "Resuelto", tone: "success" },
};
const SEVERITY: Record<Severity, string> = { critica: "Crítica", alta: "Alta", media: "Media", baja: "Baja", informativa: "Informativa" };
const EVERY_MS = 30_000;

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" }) : "Sin registro");
const time = (ms: number | null) => (ms === null ? "Sin datos" : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);
const uptime = (seconds: number) => (seconds < 3600 ? `${Math.max(1, Math.round(seconds / 60))} min` : `${Math.round(seconds / 3600)} h`);

function IncidentItem({ incident }: { incident: Incident }) {
  const state = INCIDENT[incident.state];
  return (
    <li className="space-y-2 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 break-words font-bold">{incident.service}</span>
        <Badge variant="outline" className={TONES[state.tone]}>{state.label}</Badge>
      </div>
      <p className="text-sm">{incident.description}</p>
      <DataFields columns={4} items={[
        { label: "Gravedad", value: SEVERITY[incident.severity] },
        { label: "Veces", value: incident.count },
        { label: "Desde", value: when(incident.firstAt) },
        { label: "Última vez", value: when(incident.lastAt) },
      ]} />
      <p className="text-sm text-text-2"><strong className="text-foreground">Qué afecta:</strong> {incident.impact}</p>
      {incident.state !== "resuelto" && <p className="text-sm text-text-2"><strong className="text-foreground">Qué hacer:</strong> {incident.action}</p>}
      {incident.state !== "resuelto" && incident.href && <Link href={incident.href} className="inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-4">Ir a revisarlo</Link>}
    </li>
  );
}

function ProviderItem({ provider }: { provider: ProviderRow }) {
  const state = PROVIDER_STATES[provider.state];
  const calm = provider.state === "disponible" || provider.state === "sin_uso";
  return (
    <li className="p-3" data-provider={provider.id} data-state={provider.state}>
      <details open={!calm}>
        <summary className="flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-2">
          <span className="font-semibold">{provider.label}</span>
          <Badge variant="outline" className={TONES[state.tone]}>{state.label}</Badge>
        </summary>
        <div className="space-y-2 pt-2 text-sm">
          <DataFields columns={4} items={[
            { label: "Llamadas", value: provider.total },
            { label: "Con falla", value: provider.failures },
            { label: "Tiempo normal", value: time(provider.p50Ms) },
            { label: "Las más lentas", value: time(provider.p95Ms) },
          ]} />
          <DataFields layout="lines" items={[
            { label: "Última correcta", value: when(provider.lastOkAt) },
            { label: "Última falla", value: when(provider.lastFailureAt) },
            { label: "Si no responde", value: provider.impact },
            { label: "Qué hace el CRM", value: CONTINGENCY_LABELS[provider.contingency] },
            { label: "Alternativas", value: provider.alternatives },
            !calm && { label: "Qué hacer", value: provider.action },
          ]} />
          {provider.settings && <Link href={provider.settings} className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">Configurar</Link>}
        </div>
      </details>
    </li>
  );
}

/** Servicios externos, tareas, filas e incidentes. Solo para quien opera la instancia. */
export function ServicesPanel() {
  const [data, setData] = useState<Monitor | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    const response = await fetch("/api/admin/providers", { cache: "no-store" }).catch(() => null);
    const json = (await response?.json().catch(() => null)) as (Monitor & { error?: { message?: string } }) | null;
    setBusy(false);
    if (!response?.ok || !json) return setError(json?.error?.message ?? "No se pudo consultar. Revisa tu conexión.");
    setError("");
    setData(json);
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(() => { if (document.visibilityState === "visible") void load(); }, EVERY_MS);
    return () => clearInterval(timer);
  }, [load]);

  if (!data) return error ? <LoadError message="No se pudo abrir Servicios externos." detail={error} onRetry={() => void load()} /> : <Loading kind="cards" label="Revisando servicios…" />;

  const open = data.incidents.filter((incident) => incident.state !== "resuelto");
  const closed = data.incidents.filter((incident) => incident.state === "resuelto");
  const stopped = data.workers.filter((worker) => worker.stopped);
  return (
    <div className="min-w-0 space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-2xl font-semibold">Servicios externos</h2>
          <p className="mt-1 max-w-3xl text-sm text-text-2">Cómo responden los servicios de los que depende el CRM. Se mide con el uso real desde que arrancó este proceso, hace {uptime(data.uptimeSeconds)}.</p>
        </div>
        <Button variant="outline" disabled={busy} onClick={() => void load()}>
          <RefreshCw className={`mr-2 h-4 w-4 ${busy ? "animate-spin" : ""}`} /> Actualizar
        </Button>
      </header>
      {error && <p role="alert" className="text-sm text-danger-text">{error}</p>}

      <Card>
        <CardHeader><CardTitle className="text-base font-bold">Estado del CRM</CardTitle></CardHeader>
        <CardContent>
          <DataFields columns={4} items={[
            { label: "Base de datos", value: data.database.ok ? time(data.database.latencyMs) : "No responde", tone: data.database.ok ? undefined : "text-danger-text" },
            { label: "Memoria", value: `${Math.round(data.memoryBytes / 1024 / 1024)} MB` },
            { label: "Tareas detenidas", value: stopped.length, tone: stopped.length ? "text-danger-text" : undefined },
            { label: "Accesos fallidos", value: data.signIn ? `${data.signIn.attempts}${data.signIn.blocked ? `, ${data.signIn.blocked} en pausa` : ""}` : "Sin datos" },
          ]} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base font-bold">
            {open.length || !data.incidentsComplete ? <TriangleAlert className="h-5 w-5 text-warning-text" /> : <CheckCircle2 className="h-5 w-5 text-success-text" />}
            {open.length ? `${open.length} por atender` : data.incidentsComplete ? "Nada por atender" : "No se pudo revisar todo"}
          </CardTitle>
          <CardDescription>De los últimos 7 días. Lo que no se repite en un día se da por resuelto.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {!data.incidentsComplete && <p role="alert" className="text-sm text-warning-text">Falta leer una parte: puede haber incidentes que aquí no salen. Actualiza en un momento.</p>}
          {open.length > 0 && <ul className="divide-y rounded-lg border">{open.map((incident) => <IncidentItem key={incident.key} incident={incident} />)}</ul>}
          {closed.length > 0 && (
            <details>
              <summary className="flex min-h-11 w-fit cursor-pointer items-center text-sm font-semibold">Ver lo resuelto ({closed.length})</summary>
              <ul className="mt-2 divide-y rounded-lg border">{closed.map((incident) => <IncidentItem key={incident.key} incident={incident} />)}</ul>
            </details>
          )}
        </CardContent>
      </Card>

      {(Object.keys(PROVIDER_CATEGORIES) as ProviderCategory[]).map((category) => (
        <Card key={category}>
          <CardHeader><CardTitle className="text-base font-bold">{PROVIDER_CATEGORIES[category]}</CardTitle></CardHeader>
          <CardContent>
            <ul className="divide-y rounded-lg border">{data.providers.filter((provider) => provider.category === category).map((provider) => <ProviderItem key={provider.id} provider={provider} />)}</ul>
          </CardContent>
        </Card>
      ))}

      <Card>
        <CardHeader>
          <CardTitle className="text-base font-bold">Filas de trabajo</CardTitle>
          <CardDescription>Lo que espera su turno está guardado en la base: no se pierde si el CRM se reinicia.</CardDescription>
        </CardHeader>
        <CardContent>
          {data.queues ? (
            <ul className="divide-y rounded-lg border">
              {data.queues.map((queue) => (
                <li key={queue.id} className="space-y-1.5 p-3">
                  <span className="text-sm font-semibold">{queue.label}</span>
                  <DataFields columns={3} items={[
                    { label: "En espera", value: queue.waiting },
                    { label: "Atrasadas", value: queue.late, tone: queue.late ? "text-danger-text" : undefined },
                    { label: "Fallas en 24 h", value: queue.failedToday, tone: queue.failedToday ? "text-warning-text" : undefined },
                  ]} />
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-text-2">No se pudieron leer las filas.</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base font-bold">Tareas internas</CardTitle></CardHeader>
        <CardContent>
          <ul className="divide-y rounded-lg border">
            {data.workers.map((worker) => (
              <li key={worker.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                <span className="font-semibold">{worker.label}</span>
                <span className="flex items-center gap-2 text-text-2">{when(worker.lastBeatAt)}
                  <Badge variant="outline" className={TONES[worker.stopped ? "danger" : "success"]}>{worker.stopped ? "Detenida" : "Trabajando"}</Badge>
                </span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
