"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AdminBackupsPanel } from "@/components/settings/admin-backups-panel";

type OrganizationOption = { id: string; name: string };
type QueueCount = { queue: string; status: string; count: number };
type FailedWebhook = { id: string; organizationId: string; organizationName: string; attempts: number; receivedAt: string };
type PendingJob = { queue: "turno_ia" | "automatizacion"; id: string; organizationId: string; organizationName: string; scheduledAt: string; createdAt: string };
type Activity = { id: string; actorEmail: string; action: string; targetOrganizationName: string | null; createdAt: string; metadata: Record<string, unknown> | null };
type Snapshot = {
  organizations: OrganizationOption[];
  selectedOrganizationId: string | null;
  connections: { status: Record<string, string>; note: string } | null;
  queues: QueueCount[];
  pendingJobs: PendingJob[];
  failedWebhooks: FailedWebhook[];
  activities: Activity[];
  unsupportedOperations: Array<{ key: string; reason: string }>;
};

const PROVIDERS = [
  { key: "meta_ads", label: "Meta Ads" },
  { key: "google_ads", label: "Google Ads" },
  { key: "ga4", label: "Google Analytics 4" },
] as const;

const QUEUE_LABELS: Record<string, string> = {
  turno_ia: "Turnos de IA",
  webhook_entrante: "Webhooks entrantes",
  automatizacion: "Automatizaciones",
  destinatario_campana: "Destinatarios de campañas",
  webhook_saliente: "Webhooks salientes",
};

const STATUS_LABELS: Record<string, string> = {
  queued: "En cola",
  pending: "Pendiente",
  running: "En curso",
  failed: "Fallido",
  completed: "Completado",
  processed: "Procesado",
  sent: "Enviado",
  cancelled: "Cancelado",
  delivered: "Entregado",
  skipped: "Omitido",
  waiting_window: "Esperando ventana",
};

const PENDING_QUEUE_LABELS: Record<PendingJob["queue"], string> = {
  turno_ia: "Turno de IA",
  automatizacion: "Automatización",
};

export function AdminOperationsPanel() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [organizationId, setOrganizationId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyAction, setBusyAction] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();
    const refresh = async () => {
      const params = new URLSearchParams();
      if (organizationId) params.set("organizationId", organizationId);
      try {
        const response = await fetch(`/api/admin/operations?${params}`, { cache: "no-store", signal: controller.signal });
        const data = await response.json().catch(() => null) as (Snapshot & { error?: { message?: string } }) | null;
        if (!response.ok || !data) throw new Error(data?.error?.message ?? "No se pudieron cargar las operaciones.");
        if (!active) return;
        setSnapshot(data);
        setError("");
        if (!organizationId && data.selectedOrganizationId) setOrganizationId(data.selectedOrganizationId);
      } catch (cause) {
        if (active && !controller.signal.aborted) setError(cause instanceof Error ? cause.message : "No se pudieron cargar las operaciones.");
      } finally {
        if (active && !controller.signal.aborted) {
          setLoading(false);
          timer = setTimeout(refresh, 30_000);
        }
      }
    };
    void refresh();
    return () => {
      active = false;
      controller.abort();
      if (timer) clearTimeout(timer);
    };
  }, [organizationId]);

  async function testIntegration(provider: typeof PROVIDERS[number]["key"]) {
    if (!organizationId) return;
    setBusyAction(provider); setError(""); setNotice("");
    try {
      const response = await fetch("/api/admin/operations", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "test_integration", organizationId, provider }),
      });
      const data = await response.json().catch(() => null) as { status?: string; message?: string; error?: { message?: string }; durationMs?: number } | null;
      if (!response.ok) throw new Error(data?.error?.message ?? "No se pudo probar la integración.");
      setNotice(`${data?.status ?? "Resultado"}: ${data?.message ?? "Prueba completada"}${typeof data?.durationMs === "number" ? ` (${data.durationMs.toFixed(0)} ms)` : ""}`);
      await refreshNow();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo probar la integración.");
    } finally {
      setBusyAction("");
    }
  }

  async function refreshNow() {
    setLoading(true);
    setError("");
    const params = new URLSearchParams({ organizationId });
    try {
      const response = await fetch(`/api/admin/operations?${params}`, { cache: "no-store" });
      const data = await response.json().catch(() => null) as (Snapshot & { error?: { message?: string } }) | null;
      if (!response.ok || !data) throw new Error(data?.error?.message ?? "No se pudieron actualizar las operaciones.");
      setSnapshot(data);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudieron actualizar las operaciones.");
    } finally {
      setLoading(false);
    }
  }

  async function reprocessWebhook(event: FailedWebhook) {
    const confirmation = window.prompt(`Este reintento volverá a procesar el webhook de ${event.organizationName}. Escribe REPROCESSAR para confirmar.`);
    if (confirmation !== "REPROCESSAR") return;
    setBusyAction(event.id); setError(""); setNotice("");
    try {
      const response = await fetch("/api/admin/operations", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "reprocess_failed_webhook", organizationId: event.organizationId, eventId: event.id, confirmation }),
      });
      const data = await response.json().catch(() => null) as { ok?: boolean; error?: { message?: string } } | null;
      if (!response.ok) throw new Error(data?.error?.message ?? "No se pudo reencolar el webhook.");
      setNotice(`Webhook ${event.id} reencolado para ${event.organizationName}.`);
      await refreshNow();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo reencolar el webhook.");
    } finally {
      setBusyAction("");
    }
  }

  async function cancelQueuedJob(job: PendingJob) {
    const confirmation = window.prompt(`La tarea de ${job.organizationName} aún no ha empezado. Escribe CANCELAR para quitarla de la cola.`);
    if (confirmation !== "CANCELAR") return;
    setBusyAction(job.id); setError(""); setNotice("");
    try {
      const response = await fetch("/api/admin/operations", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "cancel_queued_job", organizationId: job.organizationId, queue: job.queue, jobId: job.id, confirmation }),
      });
      const data = await response.json().catch(() => null) as { ok?: boolean; error?: { message?: string } } | null;
      if (!response.ok) throw new Error(data?.error?.message ?? "No se pudo cancelar la tarea.");
      setNotice(`${PENDING_QUEUE_LABELS[job.queue]} cancelada para ${job.organizationName}.`);
      await refreshNow();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo cancelar la tarea.");
    } finally {
      setBusyAction("");
    }
  }

  return (
    <section className="space-y-4" aria-labelledby="admin-operations-title">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="admin-operations-title" className="text-xl font-semibold">Operaciones y actividad</h2>
          <p className="mt-1 text-sm text-muted-foreground">Estados de colas persistidas, pruebas de integración permitidas y acciones recientes del operador.</p>
        </div>
        <label className="w-full max-w-sm space-y-1 text-sm font-medium">
          Negocio
          <select aria-label="Negocio para operaciones" className="w-full rounded-md border bg-background px-3 py-2" value={organizationId} onChange={(event) => { setSnapshot(null); setLoading(true); setOrganizationId(event.target.value); }}>
            {snapshot?.organizations.map((organization) => <option key={organization.id} value={organization.id}>{organization.name}</option>)}
          </select>
        </label>
        <Button size="sm" variant="outline" disabled={loading || Boolean(busyAction)} onClick={() => void refreshNow()}>{loading ? "Actualizando…" : "Actualizar operaciones"}</Button>
      </header>
      {error && <p role="alert" className="rounded-md border border-danger-soft bg-danger-tint p-3 text-sm text-danger-text">{error}</p>}
      {notice && <p role="status" className="rounded-md border border-success-soft bg-success-tint p-3 text-sm text-success-text">{notice}</p>}
      {loading && !snapshot ? <p role="status" className="text-sm text-muted-foreground">Cargando operaciones…</p> : snapshot ? (
        <>
          <Card>
            <CardHeader><CardTitle className="text-sm">Conexiones guardadas · {snapshot.organizations.find((item) => item.id === organizationId)?.name ?? "Negocio"}</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <p className="text-xs text-muted-foreground">{snapshot.connections?.note ?? "Estado de configuración no disponible."}</p>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {Object.entries(snapshot.connections?.status ?? {}).map(([key, status]) => <div key={key} className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm"><span className="break-all">{key.replaceAll("_", " ")}</span><span className="font-medium">{status}</span></div>)}
              </div>
              <div className="flex flex-wrap gap-2">
                {PROVIDERS.map((provider) => <Button key={provider.key} size="sm" variant="outline" disabled={!organizationId || Boolean(busyAction)} onClick={() => void testIntegration(provider.key)}>{busyAction === provider.key ? "Probando…" : `Probar ${provider.label}`}</Button>)}
              </div>
              <p className="text-xs text-muted-foreground">Las pruebas usan credenciales ya guardadas y tienen timeout de proveedor. No reenvían mensajes ni modifican datos de negocio.</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-sm">Trabajos durables por estado</CardTitle></CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full min-w-[500px] text-left text-sm"><thead><tr className="border-b text-xs text-muted-foreground"><th className="p-2">Cola</th><th className="p-2">Estado</th><th className="p-2">Cantidad</th></tr></thead>
                <tbody>{snapshot.queues.map((item) => <tr key={`${item.queue}-${item.status}`} className="border-b last:border-0"><td className="p-2">{QUEUE_LABELS[item.queue] ?? item.queue}</td><td className="p-2">{STATUS_LABELS[item.status] ?? item.status}</td><td className="p-2 tabular-nums">{item.count}</td></tr>)}</tbody>
              </table>
              {!snapshot.queues.length && <p className="py-3 text-sm text-muted-foreground">No hay filas en las colas persistidas.</p>}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-sm">Fallos recuperables</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {snapshot.failedWebhooks.length ? snapshot.failedWebhooks.map((event) => <div key={event.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm"><div className="min-w-0"><p className="font-medium">Webhook entrante · {event.organizationName}</p><p className="truncate font-mono text-xs text-muted-foreground">{event.id} · {event.attempts} intento(s) · {new Date(event.receivedAt).toLocaleString("es-MX")}</p></div><Button size="sm" variant="outline" disabled={Boolean(busyAction)} onClick={() => void reprocessWebhook(event)}>{busyAction === event.id ? "Reencolando…" : "Reprocesar"}</Button></div>) : <p className="text-sm text-muted-foreground">No hay webhooks entrantes fallidos retenidos.</p>}
              <p className="text-xs text-muted-foreground">El reintento requiere escribir REPROCESSAR, actualiza solo un evento fallido y lo procesa la cola existente. Los demás tipos de fallo solo se muestran; todavía no tienen acción de reintento centralizada.</p>
              {snapshot.unsupportedOperations.map((item) => <p key={item.key} className="text-xs text-muted-foreground">Reindexado: {item.reason}</p>)}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-sm">Trabajos en cola</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {snapshot.pendingJobs.length ? snapshot.pendingJobs.map((job) => <div key={`${job.queue}-${job.id}`} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm"><div className="min-w-0"><p className="font-medium">{PENDING_QUEUE_LABELS[job.queue]} · {job.organizationName}</p><p className="truncate font-mono text-xs text-muted-foreground">{job.id} · programada {new Date(job.scheduledAt).toLocaleString("es-MX")}</p></div><Button size="sm" variant="outline" disabled={Boolean(busyAction)} onClick={() => void cancelQueuedJob(job)}>{busyAction === job.id ? "Cancelando…" : "Cancelar"}</Button></div>) : <p className="text-sm text-muted-foreground">No hay turnos de IA ni automatizaciones en cola.</p>}
              <p className="text-xs text-muted-foreground">Solo se cancelan turnos de IA y automatizaciones aún en estado “en cola”; los trabajos en curso no se interrumpen.</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-sm">Actividad del operador de instancia</CardTitle></CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full min-w-[600px] text-left text-sm"><thead><tr className="border-b text-xs text-muted-foreground"><th className="p-2">Fecha</th><th className="p-2">Actor</th><th className="p-2">Acción</th><th className="p-2">Negocio</th><th className="p-2">Resultado / duración</th></tr></thead><tbody>{snapshot.activities.map((item) => { const result = typeof item.metadata?.status === "string" ? item.metadata.status : typeof item.metadata?.queued === "boolean" ? (item.metadata.queued ? "En cola" : "Registrada") : "Registrada"; const durationMs = item.metadata?.durationMs; return <tr key={item.id} className="border-b last:border-0"><td className="whitespace-nowrap p-2">{new Date(item.createdAt).toLocaleString("es-MX")}</td><td className="p-2">{item.actorEmail}</td><td className="p-2">{item.action}</td><td className="p-2">{item.targetOrganizationName ?? "—"}</td><td className="p-2 text-xs">{result}{typeof durationMs === "number" ? ` · ${durationMs.toFixed(0)} ms` : ""}</td></tr>; })}</tbody></table>
              {!snapshot.activities.length && <p className="py-3 text-sm text-muted-foreground">No hay acciones del operador registradas.</p>}
            </CardContent>
          </Card>
          <AdminBackupsPanel />
        </>
      ) : <p role="status" className="text-sm text-muted-foreground">Sin negocios disponibles en esta instancia.</p>}
    </section>
  );
}
