"use client";

import { useCallback, useEffect, useState } from "react";
import { ExternalLink, LifeBuoy } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { confirmAction } from "@/components/ui/confirm";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { AiBackupProvider, AiBackupSummary } from "@/lib/ai/providers";

const API = "/api/settings/ai/backup";
type Reply = { backup?: AiBackupSummary; error?: { message?: string } } | null;

/** Segundo proveedor de IA: contesta si el principal falla, o primero si el dueño lo decide. */
export function AiBackupCard() {
  const [backup, setBackup] = useState<AiBackupSummary | null>(null);
  const [provider, setProvider] = useState<AiBackupProvider>("groq");
  const [model, setModel] = useState("");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const show = useCallback((next: AiBackupSummary) => {
    setBackup(next);
    if (next.provider) setProvider(next.provider);
    setModel(next.model);
    setToken("");
  }, []);

  useEffect(() => {
    void (async () => {
      const response = await fetch(API, { cache: "no-store" }).catch(() => null);
      const data = (await response?.json().catch(() => null)) as Reply;
      if (response?.ok && data?.backup) show(data.backup);
    })();
  }, [show]);

  async function send(method: "PUT" | "PATCH" | "DELETE", body: unknown, done: string) {
    setBusy(true);
    setMessage(null);
    const response = await fetch(API, { method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) }).catch(() => null);
    const data = (await response?.json().catch(() => null)) as Reply;
    setBusy(false);
    if (!response?.ok || !data?.backup) return setMessage({ ok: false, text: data?.error?.message ?? "No se completó. Revisa tu conexión." });
    show(data.backup);
    setMessage({ ok: true, text: done });
  }

  // Quien no es propietario no la ve: la tarjeta principal ya le explica por qué.
  if (!backup) return null;
  const option = backup.options.find((item) => item.id === provider);
  const saved = backup.configured && backup.provider === provider;

  async function swap() {
    const primary = !backup!.primary;
    if (primary && !(await confirmAction({ title: "¿Usar el respaldo como principal?", description: "Las conversaciones se mandarán primero a este proveedor. El actual queda de reserva.", confirmLabel: "Usar como principal" }))) return;
    await send("PATCH", { primary }, primary ? "Ahora contesta primero este proveedor." : "Volvió a ser el respaldo.");
  }

  return (
    <Card aria-label="IA de respaldo">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2"><LifeBuoy className="h-4 w-4" /> IA de respaldo</CardTitle>
          <Badge variant="outline" className={backup.enabled ? "border-success-soft bg-success-tint text-success-text" : "border-border bg-subtle text-text-2"}>
            {!backup.configured ? "Sin configurar" : !backup.enabled ? "Desactivada" : backup.primary ? "Contesta primero" : "Lista por si falla"}
          </Badge>
        </div>
        <CardDescription>
          Otro proveedor que contesta cuando la IA principal falla o llega a su límite. Al activarla, las conversaciones que atienda también se mandan a esa empresa.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {backup.unreadable && <p role="alert" className="rounded-md border border-danger-soft bg-danger-tint p-3 text-sm text-danger-text">La clave guardada ya no se puede abrir. Vuelve a escribirla.</p>}
        {message && <p role={message.ok ? "status" : "alert"} className={`rounded-md border p-3 text-sm ${message.ok ? "border-success-soft bg-success-tint text-success-text" : "border-danger-soft bg-danger-tint text-danger-text"}`}>{message.text}</p>}
        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(event) => { event.preventDefault(); void send("PUT", { provider, model, ...(token ? { token } : {}) }, "Conexión comprobada y guardada."); }}
        >
          <div className="min-w-0">
            <Label htmlFor="ai-backup-provider">Proveedor</Label>
            <select id="ai-backup-provider" value={provider} onChange={(event) => { setProvider(event.target.value as AiBackupProvider); setModel(""); }} className="h-10 w-full rounded-md border bg-card px-3 text-sm">
              {backup.options.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
          </div>
          <div className="min-w-0">
            <Label htmlFor="ai-backup-model">Modelo</Label>
            <Input id="ai-backup-model" value={model} onChange={(event) => setModel(event.target.value)} placeholder={option?.modelHint} required autoComplete="off" />
          </div>
          <div className="min-w-0 sm:col-span-2">
            <Label htmlFor="ai-backup-token">Clave del respaldo{saved ? ` (guardada ····${backup.last4}, vacía la conserva)` : ""}</Label>
            <Input id="ai-backup-token" type="password" value={token} onChange={(event) => setToken(event.target.value)} required={!saved} autoComplete="off" />
            {option?.keysUrl && <a href={option.keysUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold underline underline-offset-4">Obtener una clave de {option.label}<ExternalLink className="h-3.5 w-3.5" aria-label="Se abre en otra pestaña" /></a>}
          </div>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button type="submit" disabled={busy}>{busy ? "Comprobando…" : "Comprobar y guardar respaldo"}</Button>
            {backup.configured && <Button type="button" variant="outline" disabled={busy} onClick={() => void send("PATCH", { enabled: !backup.enabled }, backup.enabled ? "Respaldo desactivado." : "Respaldo activado.")}>{backup.enabled ? "Desactivar respaldo" : "Activar respaldo"}</Button>}
            {backup.enabled && <Button type="button" variant="outline" disabled={busy} onClick={() => void swap()}>{backup.primary ? "Volver a respaldo" : "Usar como principal"}</Button>}
            {(backup.configured || backup.unreadable) && <Button type="button" variant="outline" disabled={busy} onClick={async () => { if (await confirmAction({ title: "¿Quitar el proveedor de respaldo?", description: "Se borra su clave. Si la IA principal falla, no habrá quien la sustituya.", confirmLabel: "Quitar respaldo", tone: "danger" })) await send("DELETE", null, "Respaldo eliminado."); }}>Quitar respaldo</Button>}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
