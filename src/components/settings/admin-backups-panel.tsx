"use client";

import { useCallback, useEffect, useState } from "react";
import { DataFields } from "@/components/ui/data-fields";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type BackupRun = {
  id: string;
  kind: string;
  status: string;
  sha256: string | null;
  plaintextBytes: number | null;
  ciphertextBytes: number | null;
  driveWebViewLink: string | null;
  sheetRow: number | null;
  verifiedAt: string | null;
  restoreTestedAt: string | null;
  failureCode: string | null;
  failureMessage: string | null;
  startedAt: string;
  finishedAt: string | null;
};
type BackupJob = {
  id: string;
  kind: string;
  status: string;
  stage: string;
  progress: number;
  backupRunId: string | null;
  result: Record<string, unknown> | null;
  failureCode: string | null;
  failureMessage: string | null;
  attempts: number;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
};

type Overview = {
  pgTools: { pgDump: boolean; pgRestore: boolean };
  externalRunner: boolean;
  redirectUri: string;
  connected: boolean;
  config: {
    oauthClientId: string | null;
    driveFolderId: string;
    spreadsheetId: string;
    stagingConfigured: boolean;
    retentionDays: number;
    enabled: boolean;
    lastDailyAt: string | null;
  } | null;
  runs: BackupRun[];
  jobs: BackupJob[];
  latestVerifiedBackupId: string | null;
};

const STATUS_LABELS: Record<string, string> = {
  queued: "En cola",
  running: "En curso",
  succeeded: "Terminado",
  verified: "Verificado",
  restore_tested: "Recuperación probada",
  failed: "Falló",
  cancelled: "Cancelado",
};

export function AdminBackupsPanel() {
  const [data, setData] = useState<Overview | null>(null);
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [stagingDatabaseUrl, setStagingDatabaseUrl] = useState("");
  const [retentionDays, setRetentionDays] = useState(30);
  const [enabled, setEnabled] = useState(true);
  const [error, setError] = useState("");
  // Aparte de `error`, que la actualización periódica limpia.
  const [connectError, setConnectError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const [configLoaded, setConfigLoaded] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/admin/backups", { cache: "no-store" });
      const body = await response.json().catch(() => null) as (Overview & { error?: { message?: string } }) | null;
      if (!response.ok || !body) throw new Error(body?.error?.message ?? "No se pudo leer el estado de respaldos.");
      setData(body);
      setError("");
      if (body.config && !configLoaded) {
        setClientId(body.config.oauthClientId ?? "");
        setRetentionDays(body.config.retentionDays);
        setEnabled(body.config.enabled);
        setConfigLoaded(true);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo leer el estado de respaldos.");
    }
  }, [configLoaded]);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      await refresh();
      if (active) timer = setTimeout(poll, 15_000);
    };
    void poll();
    return () => { active = false; if (timer) clearTimeout(timer); };
  }, [refresh]);

  // Vuelta de Google: el resultado llega en la URL y se quita para que recargar no lo repita.
  useEffect(() => {
    const url = new URL(window.location.href);
    const result = url.searchParams.get("respaldo");
    if (!result) return;
    if (result === "ok") setNotice("Google Drive conectado. Ya puedes crear el primer respaldo.");
    else setConnectError(result);
    url.searchParams.delete("respaldo");
    window.history.replaceState(null, "", url);
  }, []);

  async function connect() {
    setBusy("connect"); setConnectError(""); setNotice("");
    try {
      const response = await fetch("/api/admin/backups", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "start_oauth", clientId: clientId.trim(), clientSecret: clientSecret.trim() }),
      });
      const body = await response.json().catch(() => null) as { url?: string; error?: { message?: string } } | null;
      if (!response.ok || !body?.url) throw new Error(body?.error?.message ?? "No se pudo iniciar la conexión con Google.");
      window.location.assign(body.url);
    } catch (cause) {
      setConnectError(cause instanceof Error ? cause.message : "No se pudo iniciar la conexión con Google.");
      setBusy("");
    }
  }

  async function send(payload: Record<string, unknown>, label: string) {
    setBusy(label); setError(""); setNotice("");
    try {
      const response = await fetch("/api/admin/backups", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await response.json().catch(() => null) as { error?: { message?: string }; detail?: string; staging?: boolean | null } | null;
      if (!response.ok) throw new Error(body?.error?.message ?? "La operación de respaldo falló.");
      setNotice(
        label === "save_settings"
          ? "Ajustes guardados."
            : label === "test_connection"
              ? typeof body?.detail === "string"
                ? `${body.detail}${body.staging === null ? "" : body.staging ? " La base de pruebas responde." : " La base de pruebas no responde."}`
                : "Conexión verificada."
              : label === "create_backup"
                ? "Respaldo encolado; el progreso aparecerá abajo."
                : label === "test_restore"
                  ? "Prueba de restauración encolada; el progreso aparecerá abajo."
                  : "Trabajo de respaldo cancelado antes de iniciar."
      );
      if (label === "save_settings") setStagingDatabaseUrl("");
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "La operación de respaldo falló.");
    } finally {
      setBusy("");
    }
  }

  function activeRestoreJob(runId: string): boolean {
    return Boolean(data?.jobs.some((job) => job.kind === "restore_test" && job.backupRunId === runId && (job.status === "queued" || job.status === "running")));
  }

  function cancelJob(job: BackupJob) {
    const confirmation = window.prompt("El respaldo aún no ha comenzado. Escribe CANCELAR_RESPALDO para quitar el trabajo de la cola.");
    if (confirmation !== "CANCELAR_RESPALDO") return;
    void send({ action: "cancel_job", jobId: job.id, confirmation }, "cancel_job");
  }

  return (
    <section className="space-y-4" aria-labelledby="admin-backups-title">
      <header>
        <h2 id="admin-backups-title" className="text-xl font-semibold">Respaldos externos</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Copia diaria y cifrada de toda la base de datos en tu Google Drive, con un registro en Google Sheets. Se conserva {data?.config?.retentionDays ?? 30} días. No incluye fotos ni archivos.
        </p>
      </header>
      {error && <p role="alert" className="rounded-md border border-danger-soft bg-danger-tint p-3 text-sm text-danger-text">{error}</p>}
      {notice && <p role="status" className="rounded-md border border-success-soft bg-success-tint p-3 text-sm text-success-text">{notice}</p>}
      {connectError && <p role="alert" className="rounded-md border border-danger-soft bg-danger-tint p-3 text-sm text-danger-text">{connectError}</p>}
      {data && !data.pgTools.pgDump && (data.externalRunner ? (
        <p className="rounded-md border p-3 text-sm text-muted-foreground">
          Los respaldos corren una vez al día en GitHub. Lo que pidas aquí queda en cola hasta la siguiente ejecución.
        </p>
      ) : (
        <p role="alert" className="rounded-md border border-warning-soft bg-warning-tint p-3 text-sm text-warning-text">
          Este servidor no tiene las herramientas para crear la copia (pg_dump). Activa el flujo «Respaldo diario» en GitHub para que la haga.
        </p>
      ))}
      <Card>
        <CardHeader><CardTitle className="text-sm">Conexión con Google Drive</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {data?.connected && data.config ? (
            <p className="text-sm">
              Conectado. Abre <a className="underline" target="_blank" rel="noreferrer" href={`https://drive.google.com/drive/folders/${data.config.driveFolderId}`}>la carpeta de respaldos</a> o <a className="underline" target="_blank" rel="noreferrer" href={`https://docs.google.com/spreadsheets/d/${data.config.spreadsheetId}`}>el registro en Sheets</a>.
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">{data ? "Sin conexión: hoy no se está haciendo ningún respaldo." : "Comprobando la conexión…"}</p>
          )}
          <details open={data ? !data.connected : false} className="space-y-3">
            <summary className="cursor-pointer text-sm font-medium">{data?.connected ? "Volver a conectar" : "Conectar mi cuenta de Google"}</summary>
            <p className="text-xs text-muted-foreground">
              En Google Cloud crea un cliente OAuth de tipo «Aplicación web» con las API de Drive y Sheets habilitadas, y registra esta URI de redirección: <code className="break-all">{data?.redirectUri}</code>. El CRM crea su propia carpeta y su hoja, y no puede ver el resto de tu Drive.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1"><Label htmlFor="backup-client-id">ID de cliente</Label><Input id="backup-client-id" value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="….apps.googleusercontent.com" /></div>
              <div className="space-y-1"><Label htmlFor="backup-client-secret">Secreto del cliente</Label><Input id="backup-client-secret" type="password" autoComplete="off" value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} /></div>
            </div>
            <Button size="sm" disabled={Boolean(busy) || !clientId.trim() || !clientSecret.trim()} onClick={() => void connect()}>{busy === "connect" ? "Abriendo Google…" : "Conectar con Google"}</Button>
          </details>
        </CardContent>
      </Card>
      {data?.connected && (
        <Card>
          <CardHeader><CardTitle className="text-sm">Ajustes</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1"><Label htmlFor="backup-retention">Días que se conserva cada copia</Label><Input id="backup-retention" type="number" min={7} max={90} value={retentionDays} onChange={(e) => setRetentionDays(Number(e.target.value) || 30)} /></div>
              <div className="flex items-end"><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} /> Respaldo diario activo</label></div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="backup-staging">Base de pruebas para ensayar la recuperación (opcional)</Label>
              <Input id="backup-staging" type="password" autoComplete="off" value={stagingDatabaseUrl} onChange={(e) => setStagingDatabaseUrl(e.target.value)} placeholder={data.config?.stagingConfigured ? "Guardada. Pega otra solo para cambiarla" : "postgres://…"} />
              <p className="text-xs text-muted-foreground">El ensayo reemplaza todo lo que haya en esa base. Usa una vacía, nunca la de producción.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={Boolean(busy)} onClick={() => void send({ action: "save_settings", retentionDays, enabled, ...(stagingDatabaseUrl.trim() ? { stagingDatabaseUrl: stagingDatabaseUrl.trim() } : {}) }, "save_settings")}>{busy === "save_settings" ? "Guardando…" : "Guardar ajustes"}</Button>
              <Button size="sm" variant="outline" disabled={Boolean(busy)} onClick={() => void send({ action: "test_connection" }, "test_connection")}>{busy === "test_connection" ? "Probando…" : "Probar conexión"}</Button>
              <Button size="sm" variant="outline" disabled={Boolean(busy) || !(data.pgTools.pgDump || data.externalRunner)} onClick={() => void send({ action: "create_backup" }, "create_backup")}>{busy === "create_backup" ? "Respaldando…" : "Crear respaldo ahora"}</Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Guarda <code>ENCRYPTION_KEY</code> fuera del servidor: sin ella las copias no se pueden abrir. La limpieza de datos sigue bloqueada hasta ensayar una recuperación.
            </p>
          </CardContent>
        </Card>
      )}
      <Card>
        <CardHeader><CardTitle className="text-sm">Trabajos de respaldo</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {data?.jobs.length ? data.jobs.map((job) => <div key={job.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3 text-sm">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2"><strong>{job.kind === "backup_daily" ? "Respaldo diario" : job.kind === "backup_manual" ? "Respaldo manual" : "Prueba de restauración"}</strong><span>{STATUS_LABELS[job.status] ?? job.status}</span></div>
              <DataFields layout="lines" className="mt-1" items={[
                { label: "Avance", value: `${job.progress}%` },
                { label: "Creado", value: new Date(job.createdAt).toLocaleString("es-MX") },
                job.attempts ? { label: "Intento", value: job.attempts } : null,
              ]} />
              {job.failureMessage && <p role="alert" className="mt-1 text-xs text-danger-text">{job.failureMessage}</p>}
            </div>
            {job.status === "queued" && <Button size="sm" variant="outline" disabled={Boolean(busy)} onClick={() => cancelJob(job)}>{busy === "cancel_job" ? "Cancelando…" : "Cancelar"}</Button>}
          </div>) : <p className="text-sm text-muted-foreground">No hay trabajos de respaldo en cola o recientes.</p>}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-sm">Historial de respaldos</CardTitle></CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm"><thead><tr className="border-b text-xs text-muted-foreground"><th className="p-2">Fecha / tipo</th><th className="p-2">Estado</th><th className="p-2">SHA-256</th><th className="p-2">Tamaño</th><th className="p-2">Verificación</th><th className="p-2">Acción</th></tr></thead>
            <tbody>{data?.runs.map((run) => <tr key={run.id} className="border-b last:border-0"><td className="whitespace-nowrap p-2">{new Date(run.startedAt).toLocaleString("es-MX")} · {run.kind}</td><td className="p-2">{STATUS_LABELS[run.status] ?? run.status}</td><td className="p-2 font-mono text-xs">{run.sha256?.slice(0, 12) ?? "—"}</td><td className="p-2 tabular-nums">{run.ciphertextBytes ? `${(run.ciphertextBytes / 1024 / 1024).toFixed(1)} MB` : "—"}</td><td className="p-2 text-xs">{run.verifiedAt ? `Verificado ${new Date(run.verifiedAt).toLocaleString("es-MX")}` : run.failureMessage ?? "Pendiente"}</td><td className="p-2">{(run.status === "verified" || run.status === "restore_tested") && !run.restoreTestedAt ? <Button size="sm" variant="outline" disabled={Boolean(busy) || !(data.pgTools.pgRestore || data.externalRunner) || !data.config?.stagingConfigured || activeRestoreJob(run.id)} onClick={() => {
              const confirmation = window.prompt("Esto reemplaza todo lo que haya en la base de pruebas con este respaldo. No toca producción. Escribe RESTAURAR_STAGING para confirmar.");
              if (confirmation === "RESTAURAR_STAGING") void send({ action: "test_restore", runId: run.id, confirmation }, "test_restore");
            }}>{busy === "test_restore" ? "Probando…" : "Ensayar recuperación"}</Button> : run.restoreTestedAt ? <span className="text-xs text-success-text">Recuperación probada</span> : "—"}</td></tr>)}</tbody>
          </table>
          {!data?.runs.length && <p className="py-3 text-sm text-muted-foreground">Aún no hay respaldos registrados.</p>}
        </CardContent>
      </Card>
    </section>
  );
}
