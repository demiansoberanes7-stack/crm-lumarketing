"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, Check, Copy, Download, Globe2, Loader2, ShieldCheck } from "lucide-react";
import { CONNECT_DEFAULT_FIELDS, CONNECT_DEFAULT_PERMISSIONS } from "@/lib/connect/contract";

type Integration = {
  id: string; publicId: string; name: string; siteUrl: string; environment: string;
  description: string | null; status: string; permissions: string[]; fields: string[];
  publishRules: Record<string, unknown>; webhookUrl: string | null; webhookEvents: string[];
  hasWebhookSecret: boolean; lastSyncAt: string | null; createdAt: string;
};

type State = {
  crmUrl: string;
  plugin: { name: string; version: string; description: string; requiresWordPress: string; requiresPHP: string; updatedAt: string; sizeBytes: number; sha256: string | null; downloadUrl: string };
  dashboard: { total: number; activas: number; revocadas: number; solicitudes: number; errores: number; webhooksEnviados: number };
  integrations: Integration[];
  keys: Array<{ integrationId: string; keyPrefix: string; lastUsedAt: string | null; revokedAt: string | null }>;
  events: Array<{ integrationId: string; status: string; eventType: string; createdAt: string }>;
};

type Credentials = { connectionKey: string; apiKey: string; crmUrl: string };

function fmt(value: string | null | undefined): string {
  if (!value) return "—";
  return new Date(value).toLocaleString("es-MX", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function IntegrationsClient() {
  const [state, setState] = useState<State | null>(null);
  const [siteUrl, setSiteUrl] = useState("");
  const [credentials, setCredentials] = useState<Credentials | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch("/api/settings/integrations", { cache: "no-store", signal: AbortSignal.timeout(20000) });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.plugin || !Array.isArray(data?.integrations)) {
        const message = res.status === 401 ? "Tu sesión no está activa. Vuelve a iniciar sesión en el CRM."
          : res.status === 403 ? "Solo el propietario de la organización puede administrar integraciones."
          : data?.error?.code === "connect_schema_missing" ? "La base del CRM necesita la migración 0101 de Lumark Connect."
          : !res.ok ? "El servidor del CRM no pudo cargar las integraciones. Reintenta."
          : "La respuesta del CRM no corresponde a esta versión del panel.";
        setState(null);
        setLoadError(`${message} (HTTP ${res.status})`);
        return;
      }
      setState(data as State);
    } catch {
      setState(null);
      setLoadError("No hubo respuesta del CRM. Comprueba la conexión y vuelve a intentarlo.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function request(method: "POST" | "PUT" | "DELETE", body: unknown, message: string) {
    setBusy(true); setError(null); setNotice(null);
    try {
      const res = await fetch("/api/settings/integrations", {
        method, headers: { "content-type": "application/json" }, body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error?.message ?? "La operación falló");
      if (data.credentials?.connectionKey) {
        setCredentials({
          connectionKey: data.credentials.connectionKey,
          apiKey: data.credentials.apiKey,
          crmUrl: data.credentials.crmUrl ?? state?.crmUrl ?? "",
        });
      }
      await load();
      setNotice(message);
      return data;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return null;
    } finally { setBusy(false); }
  }

  async function copy(value: string, label: string) {
    await navigator.clipboard.writeText(value);
    setNotice(`${label} copiada al portapapeles.`);
  }

  return (
    <div data-module="lumark-connect" className="space-y-6 pb-10">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-text-3">Integraciones · WordPress</p>
          <h1 className="mt-1 flex items-center gap-2 text-2xl font-semibold">Lumark Connect <ShieldCheck size={20} className="text-brand-text" /></h1>
          <p className="mt-1 max-w-2xl text-sm text-text-2">Escribe la URL de tu sitio WordPress y genera una clave. Pega esa clave en el plugin y listo.</p>
        </div>
        {state?.plugin.downloadUrl ? (
          <a href={state.plugin.downloadUrl} download className="inline-flex items-center gap-2 rounded-sm border px-4 py-2 text-sm font-semibold">
            <Download size={16} /> Descargar plugin
          </a>
        ) : null}
      </header>

      {error ? <div role="alert" className="flex items-center gap-2 rounded-sm border border-red-300 bg-red-50 p-3 text-sm text-red-700"><AlertCircle size={16} />{error}</div> : null}
      {notice ? <div role="status" className="flex items-center gap-2 rounded-sm border border-green-300 bg-green-50 p-3 text-sm text-green-700"><Check size={16} />{notice}</div> : null}
      {loadError ? <div role="alert" className="space-y-2 rounded-sm border p-3 text-sm"><p>{loadError}</p><button type="button" onClick={() => void load()} className="rounded-sm border px-3 py-1">Reintentar</button></div> : null}
      {loading && !state && !loadError ? <div role="status" className="flex items-center gap-2 p-8 text-sm text-text-2"><Loader2 className="animate-spin" size={16} />Cargando Lumark Connect…</div> : null}

      {state ? (
        <>
          <section className="rounded-md border border-line bg-surface p-5">
            <h2 className="text-lg font-semibold">Conectar un sitio</h2>
            <p className="mt-1 text-sm text-text-2">Solo necesitamos la dirección de tu web. El nombre, permisos y campos se aplican automáticamente.</p>
            <div className="mt-4 flex flex-col gap-3 sm:flex-row">
              <label className="flex-1 text-sm font-medium">
                <span className="mb-1 block">URL del sitio WordPress</span>
                <input
                  type="url"
                  value={siteUrl}
                  onChange={(event) => setSiteUrl(event.target.value)}
                  placeholder="https://lumarkpropiedades.com"
                  className="w-full rounded-sm border bg-background px-3 py-2"
                />
              </label>
              <button
                disabled={busy || !siteUrl.trim()}
                onClick={() => void request("POST", { siteUrl: siteUrl.trim() }, "Sitio registrado. Copia la clave de conexión.")}
                className="self-end rounded-sm bg-brand px-5 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {busy ? "Generando…" : "Generar clave de conexión"}
              </button>
            </div>
            <p className="mt-2 text-xs text-text-3">
              Permisos: lectura de inventario, fotos y precios; sin escritura. Campos públicos: {CONNECT_DEFAULT_FIELDS.length}. Permisos concedidos: {CONNECT_DEFAULT_PERMISSIONS.length}.
            </p>
          </section>

          {credentials ? (
            <section className="rounded-md border border-green-300 bg-green-50 p-5">
              <h2 className="text-lg font-semibold text-green-800">Tu clave de conexión</h2>
              <p className="mt-1 text-sm text-green-800">Cópiala y pégala en WordPress → Lumark Connect → Clave de conexión. No necesitas copiar la URL del CRM.</p>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-sm border border-green-300 bg-white p-3">
                <code className="break-all text-sm">{credentials.connectionKey}</code>
                <button onClick={() => void copy(credentials.connectionKey, "Clave de conexión")} className="inline-flex items-center gap-1 text-sm font-semibold text-brand-text">
                  <Copy size={14} /> Copiar
                </button>
              </div>
              <p className="mt-2 text-xs text-green-800">Se muestra una sola vez. Guarda la clave en un lugar seguro.</p>
            </section>
          ) : null}

          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold">Sitios conectados</h2>
              <span className="text-xs text-text-3">{state.dashboard.activas} activo(s)</span>
            </div>
            {state.integrations.length === 0 ? (
              <p className="rounded-md border border-dashed p-6 text-sm text-text-3">Todavía no hay sitios conectados.</p>
            ) : (
              <div className="grid gap-3 lg:grid-cols-2">
                {state.integrations.map((integration) => {
                  const key = state.keys.find((k) => k.integrationId === integration.id);
                  const lastEvent = state.events.find((event) => event.integrationId === integration.id);
                  return (
                    <div key={integration.id} className="rounded-md border border-line bg-surface p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="flex items-center gap-2 font-semibold"><Globe2 size={16} /> {integration.name}</p>
                          <p className="truncate text-sm text-text-2">{integration.siteUrl.replace(/\/$/, "")}</p>
                        </div>
                        <span className="rounded-full px-2 py-0.5 text-xs font-semibold bg-accent text-text-2">{integration.status}</span>
                      </div>
                      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-3">
                        <span>API Key: {key?.lastUsedAt ? `usada ${fmt(key.lastUsedAt)}` : "sin uso"}</span>
                        <span>Webhook: {lastEvent?.status ?? "pendiente"}</span>
                        <span>Sync: {fmt(integration.lastSyncAt)}</span>
                      </div>
                      <div className="mt-3 flex flex-wrap gap-2">
                        {integration.status !== "revocada" ? (
                          <>
                            <button
                              disabled={busy}
                              onClick={() => void request("PUT", { integrationId: integration.id, action: "rotar" }, "Clave rotada. Copia la nueva clave de conexión.")}
                              className="rounded-sm border px-3 py-1.5 text-sm"
                            >Rotar clave</button>
                            <button
                              disabled={busy}
                              onClick={() => void request("PUT", { integrationId: integration.id, action: "revocar" }, "Sitio revocado.")}
                              className="rounded-sm border border-red-300 px-3 py-1.5 text-sm text-red-700"
                            >Revocar</button>
                          </>
                        ) : null}
                        {integration.status === "revocada" ? (
                          <button
                            disabled={busy}
                            onClick={() => {
                              const confirmed = window.confirm(
                                `¿Eliminar permanentemente ${integration.name}? Se borrarán también sus claves e historial de eventos.`
                              );
                              if (confirmed) void request("PUT", { integrationId: integration.id, action: "eliminar" }, "Acceso e historial eliminados.");
                            }}
                            className="rounded-sm border border-red-300 px-3 py-1.5 text-sm text-red-700"
                          >Eliminar</button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
