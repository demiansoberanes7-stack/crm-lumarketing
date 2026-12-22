"use client";

import { useCallback, useEffect, useState } from "react";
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

type Overview = {
  pgTools: { pgDump: boolean; pgRestore: boolean };
  configured: boolean;
  config: { driveFolderId: string; spreadsheetId: string; retentionDays: number; enabled: boolean; lastDailyAt: string | null } | null;
  runs: BackupRun[];
  latestVerifiedBackupId: string | null;
};

export function AdminBackupsPanel() {
  const [data, setData] = useState<Overview | null>(null);
  const [serviceAccountJson, setServiceAccountJson] = useState("");
  const [driveFolderId, setDriveFolderId] = useState("");
  const [spreadsheetId, setSpreadsheetId] = useState("");
  const [stagingDatabaseUrl, setStagingDatabaseUrl] = useState("");
  const [retentionDays, setRetentionDays] = useState(30);
  const [enabled, setEnabled] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/admin/backups", { cache: "no-store" });
      const body = await response.json().catch(() => null) as (Overview & { error?: { message?: string } }) | null;
      if (!response.ok || !body) throw new Error(body?.error?.message ?? "No se pudo leer el estado de respaldos.");
      setData(body);
      setError("");
      if (body.config) {
        setDriveFolderId(body.config.driveFolderId);
        setSpreadsheetId(body.config.spreadsheetId);
        setRetentionDays(body.config.retentionDays);
        setEnabled(body.config.enabled);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo leer el estado de respaldos.");
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  async function send(payload: Record<string, unknown>, label: string) {
    setBusy(label); setError(""); setNotice("");
    try {
      const response = await fetch("/api/admin/backups", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await response.json().catch(() => null) as { error?: { message?: string } } | null;
      if (!response.ok) throw new Error(body?.error?.message ?? "La operación de respaldo falló.");
      setNotice(label === "save_config" ? "Configuración cifrada guardada." : label === "test_connection" ? "Conexión verificada." : label === "create_backup" ? "Respaldo cifrado creado y verificado en Drive." : "Restauración probada en staging.");
      if (label === "save_config") {
        setServiceAccountJson("");
        setStagingDatabaseUrl("");
      }
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "La operación de respaldo falló.");
    } finally {
      setBusy("");
    }
  }

  return (
    <section className="space-y-4" aria-labelledby="admin-backups-title">
      <header>
        <h2 id="admin-backups-title" className="text-xl font-semibold">Respaldos externos</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Copia completa de PostgreSQL cifrada AES-256-GCM en Google Drive, manifiesto en Google Sheets y retención diaria de {data?.config?.retentionDays ?? 30} días. Ningún secreto se muestra de nuevo después de guardarlo.
        </p>
      </header>
      {error && <p role="alert" className="rounded-md border border-danger-soft bg-danger-tint p-3 text-sm text-danger-text">{error}</p>}
      {notice && <p role="status" className="rounded-md border border-success-soft bg-success-tint p-3 text-sm text-success-text">{notice}</p>}
      {data && !data.pgTools.pgDump && (
        <p role="alert" className="rounded-md border border-warning-soft bg-warning-tint p-3 text-sm text-warning-text">
          Este entorno no tiene pg_dump/pg_restore instalados; no se puede crear ni probar un respaldo hasta desplegar la imagen con las herramientas de PostgreSQL.
        </p>
      )}
      <Card>
        <CardHeader><CardTitle className="text-sm">Configuración owner-only</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1"><Label htmlFor="backup-folder">ID de carpeta de Drive</Label><Input id="backup-folder" value={driveFolderId} onChange={(e) => setDriveFolderId(e.target.value)} placeholder="Carpeta exclusiva de respaldos" /></div>
            <div className="space-y-1"><Label htmlFor="backup-sheet">ID de hoja de cálculo</Label><Input id="backup-sheet" value={spreadsheetId} onChange={(e) => setSpreadsheetId(e.target.value)} placeholder="Hoja con la pestaña Backups" /></div>
            <div className="space-y-1"><Label htmlFor="backup-retention">Retención (días)</Label><Input id="backup-retention" type="number" min={7} max={90} value={retentionDays} onChange={(e) => setRetentionDays(Number(e.target.value) || 30)} /></div>
            <div className="flex items-end"><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} /> Respaldos diarios activos</label></div>
          </div>
          <div className="space-y-1"><Label htmlFor="backup-sa">JSON de cuenta de servicio</Label><textarea id="backup-sa" rows={3} value={serviceAccountJson} onChange={(e) => setServiceAccountJson(e.target.value)} placeholder="Pega el JSON completo; se cifra antes de guardarse" className="w-full rounded-md border bg-background p-2 font-mono text-xs" /></div>
          <div className="space-y-1"><Label htmlFor="backup-staging">URL de PostgreSQL de staging (aislado)</Label><Input id="backup-staging" type="password" value={stagingDatabaseUrl} onChange={(e) => setStagingDatabaseUrl(e.target.value)} placeholder="postgres://…" /></div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={Boolean(busy) || !driveFolderId || !spreadsheetId || serviceAccountJson.length < 40 || stagingDatabaseUrl.length < 20} onClick={() => void send({ action: "save_config", serviceAccountJson, driveFolderId, spreadsheetId, stagingDatabaseUrl, retentionDays, enabled }, "save_config")}>{busy === "save_config" ? "Guardando…" : "Guardar configuración cifrada"}</Button>
            <Button size="sm" variant="outline" disabled={!data?.configured || Boolean(busy)} onClick={() => void send({ action: "test_connection" }, "test_connection")}>{busy === "test_connection" ? "Probando…" : "Probar Drive y Sheets"}</Button>
            <Button size="sm" variant="outline" disabled={!data?.configured || !data.pgTools.pgDump || Boolean(busy)} onClick={() => void send({ action: "create_backup" }, "create_backup")}>{busy === "create_backup" ? "Respaldando…" : "Crear respaldo manual"}</Button>
          </div>
          <p className="text-xs text-muted-foreground">La limpieza destructiva permanece bloqueada hasta que exista un respaldo verificado con restauración probada en staging.</p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-sm">Historial de respaldos</CardTitle></CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm"><thead><tr className="border-b text-xs text-muted-foreground"><th className="p-2">Fecha / tipo</th><th className="p-2">Estado</th><th className="p-2">SHA-256</th><th className="p-2">Tamaño</th><th className="p-2">Verificación</th><th className="p-2">Acción</th></tr></thead>
            <tbody>{data?.runs.map((run) => <tr key={run.id} className="border-b last:border-0"><td className="whitespace-nowrap p-2">{new Date(run.startedAt).toLocaleString("es-MX")} · {run.kind}</td><td className="p-2">{run.status}</td><td className="p-2 font-mono text-xs">{run.sha256?.slice(0, 12) ?? "—"}</td><td className="p-2 tabular-nums">{run.ciphertextBytes ? `${(run.ciphertextBytes / 1024 / 1024).toFixed(1)} MB` : "—"}</td><td className="p-2 text-xs">{run.verifiedAt ? `Verificado ${new Date(run.verifiedAt).toLocaleString("es-MX")}` : run.failureMessage ?? "Pendiente"}</td><td className="p-2">{(run.status === "verified" || run.status === "restore_tested") && !run.restoreTestedAt ? <Button size="sm" variant="outline" disabled={Boolean(busy) || !data.pgTools.pgRestore} onClick={() => {
              const confirmation = window.prompt("Esto restaurará el respaldo en la base de staging aislada, nunca en producción. Escribe RESTAURAR_STAGING para confirmar.");
              if (confirmation === "RESTAURAR_STAGING") void send({ action: "test_restore", runId: run.id, confirmation }, "test_restore");
            }}>{busy === "test_restore" ? "Probando…" : "Probar restore"}</Button> : run.restoreTestedAt ? <span className="text-xs text-success-text">Restore probado</span> : "—"}</td></tr>)}</tbody>
          </table>
          {!data?.runs.length && <p className="py-3 text-sm text-muted-foreground">Aún no hay respaldos registrados.</p>}
        </CardContent>
      </Card>
    </section>
  );
}
