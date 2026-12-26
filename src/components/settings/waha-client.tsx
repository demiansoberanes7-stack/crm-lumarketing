"use client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import { WahaAdvanced } from "./waha-advanced";
import type { WahaSettings } from "@/lib/waha-settings";
import { confirmAction } from "@/components/ui/confirm";
type Connection = { baseUrl: string; sessionName: string; apiKeyLast4: string; sessionStatus: string; webhookUrl: string; error: string | null; account: string | null; restrictions: unknown; settings: WahaSettings | null; engine: string | null };
/** Estados que informa WAHA, en palabras; uno desconocido se muestra tal cual. */
const SESSION_LABEL: Record<string, string> = { WORKING: "Conectado", SCAN_QR_CODE: "Falta escanear el código QR", STARTING: "Iniciando", STOPPED: "Detenido", FAILED: "Falló" };
export function WahaClient() {
  const [connection, setConnection] = useState<Connection | null>(null);
  const [baseUrl, setBaseUrl] = useState("");
  const [sessionName, setSessionName] = useState("default");
  const [apiKey, setApiKey] = useState("");
  const [qr, setQr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const load = useCallback(async (initialize = false) => {
    const res = await fetch("/api/settings/whatsapp/waha");
    if (!res.ok) throw new Error("No se pudo consultar WAHA; se requiere una sesión de propietario");
    const data = await res.json() as { connection: Connection | null };
    setConnection(data.connection);
    if (initialize && data.connection) { setBaseUrl(data.connection.baseUrl); setSessionName(data.connection.sessionName); }
    if (data.connection?.sessionStatus !== "SCAN_QR_CODE") setQr(null);
  }, []);
  useEffect(() => { void load(true).catch((e: Error) => setNotice(e.message)); }, [load]);
  useEffect(() => {
    if (!connection) return;
    const timer = setInterval(() => { void load().catch(() => setNotice("No se pudo actualizar el estado")); }, 10000);
    return () => clearInterval(timer);
  }, [connection, load]);
  useEffect(() => {
    if (!qr || connection?.sessionStatus !== "SCAN_QR_CODE") return;
    const timer = setInterval(() => {
      void fetch("/api/settings/whatsapp/waha", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "qr" }) }).then(async (res) => { if (res.ok) { const data = await res.json(); setQr(data.qr); } }).catch(() => {});
    }, 20000);
    return () => clearInterval(timer);
  }, [qr, connection?.sessionStatus]);
  async function request(method: string, body?: unknown) {
    setBusy(true); setNotice("");
    try {
      const res = await fetch("/api/settings/whatsapp/waha", { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error?.message ?? "No se pudo completar la acción");
      if (data.qr) setQr(data.qr);
      if (method === "PUT") setApiKey("");
      await load();
      setNotice(data.sessionStatus ? `Estado: ${data.sessionStatus}` : "Operación completada");
      return true;
    } catch (e) { setNotice(e instanceof Error ? e.message : "Error de conexión"); return false; }
    finally { setBusy(false); }
  }
  return <div className="max-w-3xl space-y-5">
    <header><h2 className="text-xl font-semibold">WAHA</h2><p className="text-sm text-text-2">Conecta tu servidor WAHA y vincula WhatsApp mediante QR. La API key permanece en el servidor del CRM.</p></header>
    <form className="rounded-xl border bg-card p-4 shadow-xs space-y-3" onSubmit={(e) => { e.preventDefault(); void request("PUT", { baseUrl, sessionName, apiKey }); }}>
      <label className="block text-[13px] font-medium">URL del servidor<Input className="mt-1" required type="url" placeholder="https://waha.tudominio.com" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} /></label>
      <label className="block text-[13px] font-medium">Sesión<Input className="mt-1" required value={sessionName} onChange={(e) => setSessionName(e.target.value)} /></label>
      <label className="block text-[13px] font-medium">API key<Input className="mt-1" type="password" autoComplete="new-password" placeholder={connection ? `Guardada · …${connection.apiKeyLast4}; deja vacío para conservar` : "X-Api-Key"} value={apiKey} onChange={(e) => setApiKey(e.target.value)} /></label>
      <Button size="sm" disabled={busy}>Probar y guardar servidor</Button>
    </form>
    {connection && <section className="rounded-xl border bg-card p-4 shadow-xs space-y-3">
      <p><strong>Estado:</strong> <Badge variant={connection.sessionStatus === "WORKING" ? "success" : connection.sessionStatus === "FAILED" ? "destructive" : "warning"}>{SESSION_LABEL[connection.sessionStatus] ?? connection.sessionStatus}</Badge> {connection.account && `· ${connection.account}`}</p>
      {connection.error && <p role="alert" className="text-sm text-danger-text">{connection.error}</p>}
      <div className="flex flex-wrap gap-2">{([ ["test", "Probar conexión"], ["start", "Iniciar y configurar webhook"], ["qr", "Mostrar QR"], ["stop", "Detener"], ["restart", "Reiniciar"], ["webhook", "Reparar webhook"] ] as const).map(([action, label]) => <Button size="sm" variant="outline" key={action} disabled={busy} onClick={() => void request("POST", { action })}>{label}</Button>)}</div>
      <p className="text-xs text-text-2">Reparar el webhook conserva las demás opciones de la sesión; WAHA puede reiniciarla al aplicar cambios.</p>
      {qr && <Image unoptimized src={qr} width={256} height={256} alt="QR para vincular WhatsApp a WAHA" className="h-64 w-64 bg-white p-2" />}
      {connection.sessionStatus.startsWith("PASSKEY") && <p>WhatsApp solicita una confirmación adicional. Complétala desde tu teléfono y el panel WAHA; el CRM actualizará el estado automáticamente.</p>}
      <label className="block text-sm">Webhook del CRM<Input className="mt-1" readOnly value={connection.webhookUrl} /></label>
      <Button size="sm" variant="outline" onClick={() => void navigator.clipboard.writeText(connection.webhookUrl).then(() => setNotice("URL copiada")).catch(() => setNotice("Selecciona y copia la URL manualmente"))}>Copiar webhook</Button>
      <p className="text-xs">Eventos: message.any, message.ack, session.status. Firma HMAC SHA-512 y reintentos automáticos al configurar.</p>
      {connection.restrictions ? <details><summary>Restricciones informadas por WhatsApp</summary><pre className="overflow-auto text-xs">{JSON.stringify(connection.restrictions as Record<string, unknown>, null, 2)}</pre></details> : null}
      <div className="flex gap-3"><Button size="sm" variant="outline" className="text-danger-text" disabled={busy} onClick={async () => { if (await confirmAction({ title: "¿Cerrar sesión en WhatsApp?", description: "Necesitarás vincularlo de nuevo con el código QR.", confirmLabel: "Cerrar sesión", tone: "danger" })) void request("POST", { action: "logout" }); }}>Cerrar sesión WhatsApp</Button><Button size="sm" variant="outline" className="text-danger-text" disabled={busy} onClick={async () => { if (await confirmAction({ title: "¿Desconectar WAHA del CRM?", description: "El historial de conversaciones se conserva.", confirmLabel: "Desconectar", tone: "danger" })) void request("DELETE"); }}>Desconectar del CRM</Button></div>
    </section>}
    <WahaAdvanced key={`${connection?.baseUrl ?? "none"}/${connection?.sessionName ?? "default"}/${connection?.settings !== null}`} initial={connection?.settings ?? null} engine={connection?.engine ?? null} busy={busy || !connection} onSave={(settings) => request("POST", { action: "configure", settings })} />
    {!connection && <p className="text-sm text-text-2">Guarda primero el servidor WAHA para aplicar la configuración de sesión.</p>}
    {notice && <p role="status" className="rounded-lg border bg-subtle p-3 text-sm">{notice}</p>}
  </div>;
}
