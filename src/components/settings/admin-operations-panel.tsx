"use client";

import { useEffect, useState } from "react";
import { DataFields } from "@/components/ui/data-fields";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { confirmAction } from "@/components/ui/confirm";
import { ACCESS_LOG_DAYS } from "@/lib/admin-operations";
import { AdminBackupsPanel } from "@/components/settings/admin-backups-panel";
import { Loading } from "@/components/ui/loading";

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

const ACTION_LABELS: Record<string, string> = {
  "organization.enter": "Entró a un negocio",
  "organization.delete": "Eliminó un negocio",
  "member.password.reset": "Cambió una contraseña",
  "integration.connection.test": "Probó una conexión",
  "queue.job.cancel": "Quitó una tarea de la cola",
  "inbound_webhook.reprocess_failed": "Reprocesó un mensaje",
  "inbound_webhook.discard_failed": "Borró un mensaje fallido",
  "data_leftovers.delete": "Limpió datos borrados",
  "activity.clear": "Vació el registro",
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

  async function refreshNow(keepError = false) {
    setLoading(true);
    if (!keepError) setError("");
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

  async function operate(body: Record<string, unknown>) {
    const response = await fetch("/api/admin/operations", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    if (response?.ok) return;
    const data = await response?.json().catch(() => null) as { error?: { message?: string } } | null;
    throw new Error(data?.error?.message ?? "No se completó la operación. Revisa tu conexión.");
  }

  /** Uno por uno: si alguno falla, los anteriores ya quedaron y se dice cuántos. */
  async function resolveFailed(events: FailedWebhook[], action: "reprocess" | "discard") {
    const many = events.length > 1;
    const accepted = await confirmAction(action === "reprocess" ? {
      title: many ? `¿Reprocesar ${events.length} mensajes?` : "¿Reprocesar este mensaje?",
      description: "Se vuelve a intentar meterlos a la Bandeja. No se duplican los que ya entraron.",
      confirmLabel: "Reprocesar",
    } : {
      title: many ? `¿Borrar ${events.length} mensajes fallidos?` : "¿Borrar este mensaje fallido?",
      description: "Son mensajes de clientes que nunca entraron a la Bandeja. Si los borras no se pueden recuperar: prueba antes «Reprocesar».",
      confirmLabel: "Borrar",
      tone: "danger",
    });
    if (!accepted) return;
    setBusyAction(many ? "failed" : events[0]!.id); setError(""); setNotice("");
    let done = 0;
    try {
      for (const event of events) {
        await operate(action === "reprocess"
          ? { action: "reprocess_failed_webhook", organizationId: event.organizationId, eventId: event.id, confirmation: "REPROCESSAR" }
          : { action: "discard_failed_webhook", organizationId: event.organizationId, eventId: event.id, confirmation: "DESCARTAR" });
        done += 1;
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se completó la operación.");
    }
    if (done > 0) setNotice(action === "reprocess" ? `${done} en camino a la Bandeja.` : `${done} borrados.`);
    await refreshNow(true);
    setBusyAction("");
  }

  async function clearActivity() {
    const accepted = await confirmAction({
      title: "¿Vaciar este registro?",
      description: `Se borran las acciones anteriores, incluidas las de negocios que ya no existen. Las entradas a otros negocios se conservan ${ACCESS_LOG_DAYS} días.`,
      confirmLabel: "Vaciar registro",
      tone: "danger",
    });
    if (!accepted) return;
    setBusyAction("activity"); setError(""); setNotice("");
    try {
      await operate({ action: "clear_activity", confirmation: "BORRAR" });
      await refreshNow();
      setNotice("Registro vacío.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo vaciar el registro.");
    } finally {
      setBusyAction("");
    }
  }

  async function cancelQueuedJob(job: PendingJob) {
    const confirmation = "CANCELAR";
    if (!(await confirmAction({ title: "¿Quitar esta tarea de la cola?", description: `Es de ${job.organizationName} y aún no ha empezado.`, confirmLabel: "Quitar tarea", tone: "danger" }))) return;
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
      {loading && !snapshot ? <Loading kind="form" rows={4} label="Cargando operaciones…" /> : snapshot ? (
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
            <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-sm">Mensajes que no entraron a la Bandeja</CardTitle>
              {snapshot.failedWebhooks.length > 1 && (
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" disabled={Boolean(busyAction)} onClick={() => void resolveFailed(snapshot.failedWebhooks, "reprocess")}>Reprocesar todos</Button>
                  <Button size="sm" variant="outline" className="text-danger-text" disabled={Boolean(busyAction)} onClick={() => void resolveFailed(snapshot.failedWebhooks, "discard")}>Borrar todos</Button>
                </div>
              )}
            </CardHeader>
            <CardContent className="space-y-2" data-failed-webhooks>
              {snapshot.failedWebhooks.length ? snapshot.failedWebhooks.map((event) => (
                <div key={event.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium">{event.organizationName}</p>
                    <p className="text-xs text-muted-foreground">{new Date(event.receivedAt).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" })} · {event.attempts} intentos</p>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" disabled={Boolean(busyAction)} onClick={() => void resolveFailed([event], "reprocess")}>{busyAction === event.id ? "Un momento…" : "Reprocesar"}</Button>
                    <Button size="sm" variant="ghost" className="text-danger-text" disabled={Boolean(busyAction)} onClick={() => void resolveFailed([event], "discard")}>Borrar</Button>
                  </div>
                </div>
              )) : <p className="text-sm text-muted-foreground">No hay mensajes pendientes de entrar.</p>}
              {snapshot.failedWebhooks.length === 20 && <p className="text-xs text-muted-foreground">Se muestran los 20 más recientes.</p>}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-sm">Trabajos en cola</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {snapshot.pendingJobs.length ? snapshot.pendingJobs.map((job) => <div key={`${job.queue}-${job.id}`} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm"><div className="min-w-0"><p className="font-medium">{PENDING_QUEUE_LABELS[job.queue]} · {job.organizationName}</p><DataFields layout="lines" className="mt-0.5" items={[{ label: "Programado", value: new Date(job.scheduledAt).toLocaleString("es-MX") }, { label: "Folio", value: job.id }]} /></div><Button size="sm" variant="outline" disabled={Boolean(busyAction)} onClick={() => void cancelQueuedJob(job)}>{busyAction === job.id ? "Cancelando…" : "Cancelar"}</Button></div>) : <p className="text-sm text-muted-foreground">No hay turnos de IA ni automatizaciones en cola.</p>}
              <p className="text-xs text-muted-foreground">Solo se cancelan turnos de IA y automatizaciones aún en estado “en cola”; los trabajos en curso no se interrumpen.</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-sm">Actividad del operador de instancia</CardTitle>
              {snapshot.activities.length > 0 && <Button size="sm" variant="outline" className="text-danger-text" disabled={Boolean(busyAction)} onClick={() => void clearActivity()}>Vaciar registro</Button>}
            </CardHeader>
            <CardContent data-operator-activity>
              {snapshot.activities.length ? (
                <ul className="divide-y">
                  {snapshot.activities.map((item) => (
                    <li key={item.id} className="py-2 text-sm">
                      <p className="font-medium">{ACTION_LABELS[item.action] ?? item.action}{item.targetOrganizationName ? ` · ${item.targetOrganizationName}` : ""}</p>
                      <DataFields layout="lines" className="mt-0.5" items={[
                        { label: "Fecha", value: new Date(item.createdAt).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" }) },
                        { label: "Quién", value: item.actorEmail },
                        typeof item.metadata?.status === "string" && { label: "Estado", value: item.metadata.status },
                      ]} />
                    </li>
                  ))}
                </ul>
              ) : <p className="py-3 text-sm text-muted-foreground">No hay acciones registradas.</p>}
            </CardContent>
          </Card>
          <AdminBackupsPanel />
        </>
      ) : <p role="status" className="text-sm text-muted-foreground">Sin negocios disponibles en esta instancia.</p>}
    </section>
  );
}
