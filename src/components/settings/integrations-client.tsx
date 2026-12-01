"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle, ArrowRight, Check, ChevronRight, Copy, Download,
  Globe2, KeyRound, Loader2, Plus, ShieldCheck, X,
} from "lucide-react";

type Integration = {
  id: string; publicId: string; name: string; siteUrl: string; environment: string;
  description: string | null; status: string; permissions: string[]; fields: string[];
  publishRules: Record<string, unknown>; webhookUrl: string | null; webhookEvents: string[];
  hasWebhookSecret: boolean; lastSyncAt: string | null; createdAt: string;
};

type State = {
  crmUrl: string;
  plugin: { name: string; version: string; description: string; requiresWordPress: string; requiresPHP: string; updatedAt: string; sizeBytes: number; sha256: string | null; downloadUrl: string; changelog: string[] };
  dashboard: { total: number; activas: number; desconectadas: number; revocadas: number; solicitudes: number; errores: number; webhooksEnviados: number; webhooksPendientes: number };
  integrations: Integration[];
  keys: Array<{ integrationId: string; keyPrefix: string; name: string; lastUsedAt: string | null; expiresAt: string | null; revokedAt: string | null; createdAt: string }>;
  events: Array<{ integrationId: string; status: string; eventType: string; createdAt: string }>;
  audit: Array<{ integrationId: string | null; method: string; endpoint: string; statusCode: number; permission: string | null; createdAt: string }>;
  catalog: { permissions: string[]; fields: string[]; events: string[] };
};

type Credentials = { apiKey: string; integrationId: string };

const STEPS = [
  { title: "Descargar e instalar", hint: "Descarga el ZIP y súbelo desde Plugins → Añadir nuevo en WordPress." },
  { title: "Registrar sitio", hint: "Solo nombre y dominio. El resto se configura automáticamente." },
  { title: "Permisos", hint: "Selecciona lo que WordPress podrá leer. Por defecto, solo lo esencial." },
  { title: "Credenciales", hint: "Copia la URL del CRM y la API Key. Se muestran una sola vez." },
  { title: "Conectar WordPress", hint: "Pega ambos valores en Lumark Connect y pulsa Conectar." },
  { title: "Verificar conexión", hint: "Comprobamos autenticación, identidad y permisos con solicitudes reales." },
  { title: "Sincronizar inventario", hint: "Primera sincronización completa con paginación." },
  { title: "Publicar", hint: "Genera el shortcode y pégalo en tu página." },
];

const DEFAULT_PERMS = ["inventory.read", "property.read", "photo.read", "price.read", "features.read", "availability.read", "webhook.receive"];
const DEFAULT_FIELDS = ["id", "name", "descripcion", "precio", "moneda", "caracteristicas", "fotoPrincipal", "galeria", "disponibilidad"];

function fmt(value: string | null | undefined): string {
  if (!value) return "—";
  return new Date(value).toLocaleString("es-MX", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function IntegrationsClient() {
  const [state, setState] = useState<State | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [wizard, setWizard] = useState<number | null>(null);
  const [creds, setCreds] = useState<Credentials | null>(null);
  const [form, setForm] = useState({ name: "", siteUrl: "", environment: "produccion", permissions: DEFAULT_PERMS, fields: DEFAULT_FIELDS });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [advanced, setAdvanced] = useState(false);
  const [detailTab, setDetailTab] = useState<"general" | "permisos" | "actividad">("general");

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch("/api/settings/integrations", { cache: "no-store", signal: AbortSignal.timeout(20000) });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.plugin || !Array.isArray(data?.integrations)) {
        const message = res.status === 401 ? "Tu sesión no está activa. Vuelve a iniciar sesión en el CRM."
          : res.status === 403 ? "Solo el propietario de la organización puede administrar integraciones."
          : res.status === 404 ? "Esta instalación del CRM no tiene disponible la ruta de integraciones."
          : data?.error?.code === "connect_schema_missing" ? "La base del CRM necesita la migración 0101 de Lumark Connect. Pide al administrador que revise las migraciones de esta instalación."
          : !res.ok ? "El servidor del CRM no pudo cargar las integraciones. Reintenta; si persiste, indica este código al administrador."
          : "La respuesta del CRM no corresponde a esta versión del panel. Recarga la página y comprueba la versión instalada.";
        setState(null);
        setLoadError(`${message} (HTTP ${res.status})`);
        return;
      }
      setState(data as State);
      setSelectedId((prev) => prev ?? data.integrations[0]?.id ?? null);
    } catch {
      setState(null);
      setLoadError("No hubo respuesta del CRM. Comprueba la conexión y vuelve a intentarlo.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function send(method: "POST" | "PATCH" | "PUT" | "DELETE", body: unknown, message?: string) {
    setBusy(true); setError(null); setNotice(null);
    try {
      const res = await fetch("/api/settings/integrations", {
        method, headers: { "content-type": "application/json" }, body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error?.message ?? "La operación falló");
      await load();
      if (data.credentials) setCreds(data.credentials);
      if (data.integration?.id) setSelectedId(data.integration.id as string);
      setNotice(message ?? "Cambios aplicados correctamente.");
      return data;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return null;
    } finally { setBusy(false); }
  }

  async function copy(value: string, label: string) {
    await navigator.clipboard.writeText(value);
    setNotice(`${label} copiado al portapapeles.`);
  }

  const selected = state?.integrations.find((i) => i.id === selectedId) ?? null;
  const key = state?.keys.find((k) => k.integrationId === selectedId) ?? null;
  const step = STEPS[wizard ?? 0] ?? STEPS[0]!;

  return (
    <div data-module="lumark-connect" className="space-y-6 pb-10">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-text-3">Integraciones · WordPress</p>
          <h1 className="mt-1 flex items-center gap-2 text-2xl font-semibold">Lumark Connect <ShieldCheck size={20} className="text-brand-text" /></h1>
          <p className="mt-1 max-w-2xl text-sm text-text-2">Vincula tu sitio WordPress con Lumark CRM usando solo la URL del CRM y una API Key. Endpoints, permisos y webhooks se descubren automáticamente.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button disabled={!state || loading} onClick={() => setWizard(0)} className="inline-flex items-center gap-2 rounded-sm bg-brand px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
            <Plus size={16} /> Conectar sitio web
          </button>
          {state?.plugin.downloadUrl ? (
            <a href={state.plugin.downloadUrl} download className="inline-flex items-center gap-2 rounded-sm border px-4 py-2 text-sm font-semibold">
              <Download size={16} /> Descargar plugin
            </a>
          ) : null}
        </div>
      </header>

      {error ? <div role="alert" className="flex items-center gap-2 rounded-sm border border-red-300 bg-red-50 p-3 text-sm text-red-700"><AlertCircle size={16} />{error}</div> : null}
      {notice ? <div role="status" className="flex items-center gap-2 rounded-sm border border-green-300 bg-green-50 p-3 text-sm text-green-700"><Check size={16} />{notice}</div> : null}
      {loadError ? <div role="alert" className="space-y-2 rounded-sm border p-3 text-sm"><p>{loadError}</p><button type="button" onClick={() => void load()} className="rounded-sm border px-3 py-1">Reintentar</button></div> : null}
      {loading && !state && !loadError ? <div role="status" className="flex items-center gap-2 p-8 text-sm text-text-2"><Loader2 className="animate-spin" size={16} />Cargando Lumark Connect…</div> : null}

      {state && state.integrations.length === 0 ? (
        <section className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
          <div className="rounded-md border border-line bg-surface p-8">
            <div className="mb-5 flex h-11 w-11 items-center justify-center rounded-md bg-brand-tint text-brand-text"><Globe2 size={22} /></div>
            <h2 className="text-xl font-semibold">Tu inventario, publicado sin fricción</h2>
            <p className="mt-2 max-w-xl text-sm text-text-2">Conecta tu sitio para publicar propiedades autorizadas, sincronizar cambios automáticamente y mantener un solo inventario actualizado en el CRM.</p>
            <ul className="mt-5 grid gap-3 text-sm sm:grid-cols-2">
              {["Conexión en 2 pasos: URL y API Key", "Webhooks firmados y automáticos", "Campos visibles configurables", "Diseño adaptable a tu tema"].map((item) => (
                <li key={item} className="flex items-start gap-2"><Check size={16} className="mt-0.5 text-brand-text" />{item}</li>
              ))}
            </ul>
            <button onClick={() => setWizard(0)} className="mt-6 inline-flex items-center gap-2 rounded-sm bg-brand px-5 py-2.5 text-sm font-semibold text-white">Empezar <ArrowRight size={16} /></button>
          </div>
          <div className="rounded-md border border-line bg-surface p-6">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-text-3">Descarga oficial</p>
            <h3 className="mt-1 text-lg font-semibold">{state.plugin.name}</h3>
            <p className="mt-1 text-sm text-text-2">{state.plugin.description}</p>
            <dl className="mt-5 space-y-2 text-sm">
              {[["Versión", state.plugin.version], ["WordPress", state.plugin.requiresWordPress], ["PHP", state.plugin.requiresPHP], ["Tamaño", `${Math.round(state.plugin.sizeBytes / 1024)} KB`], ["Actualizado", state.plugin.updatedAt]].map(([label, value]) => (
                <div key={label} className="flex justify-between gap-3 border-b pb-1"><dt className="text-text-3">{label}</dt><dd className="font-medium">{value}</dd></div>
              ))}
            </dl>
            <ul className="mt-4 text-xs text-text-2">{state.plugin.changelog.map((c) => <li key={c} className="mb-1">• {c}</li>)}</ul>
            {state.plugin.sha256 ? <p className="mt-3 truncate text-[11px] text-text-3">SHA-256 {state.plugin.sha256}</p> : null}
          </div>
        </section>
      ) : null}

      {state && state.integrations.length > 0 ? (
        <>
          <section className="grid gap-3 sm:grid-cols-4">
            {[
              ["Sitios vinculados", state.dashboard.total], ["Activos", state.dashboard.activas],
              ["Solicitudes API", state.dashboard.solicitudes], ["Webhooks enviados", state.dashboard.webhooksEnviados],
            ].map(([label, value]) => (
              <div key={String(label)} className="rounded-sm border border-line bg-surface p-4">
                <p className="text-[11px] uppercase tracking-wide text-text-3">{label}</p>
                <p className="mt-1 text-xl font-semibold">{String(value)}</p>
              </div>
            ))}
          </section>

          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold">Sitios conectados</h2>
              <button onClick={() => setWizard(0)} className="inline-flex items-center gap-1 text-sm text-brand-text"><Plus size={14} /> Nuevo sitio</button>
            </div>
            <div className="grid gap-3 lg:grid-cols-2">
              {state.integrations.map((i) => {
                const siteKey = state.keys.find((k) => k.integrationId === i.id);
                const lastEvent = state.events.filter((e) => e.integrationId === i.id)[0];
                return (
                  <button key={i.id} onClick={() => { setSelectedId(i.id); setDetailTab("general"); }} className={`rounded-md border p-4 text-left transition-colors ${selectedId === i.id ? "border-brand bg-brand-tint" : "border-line bg-surface hover:bg-accent"}`}>
                    <div className="flex items-start justify-between gap-3">
                      <div><p className="font-semibold">{i.name}</p><p className="text-sm text-text-2">{i.siteUrl.replace(/\/$/, "")}</p></div>
                      <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${i.status === "activa" ? "bg-green-100 text-green-800" : "bg-accent text-text-2"}`}>{i.status}</span>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-3">
                      <span>Creado {fmt(i.createdAt)}</span>
                      <span>Última actividad {fmt(siteKey?.lastUsedAt)}</span>
                      <span>Sync {fmt(i.lastSyncAt)}</span>
                      <span>{i.permissions.length} permisos</span>
                      <span>{lastEvent ? `Webhook ${lastEvent.status}` : "Sin webhooks"}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {selected ? (
            <section className="rounded-md border border-line bg-surface p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] uppercase tracking-wide text-text-3">Detalle del sitio</p>
                  <h2 className="text-lg font-semibold">{selected.name}</h2>
                  <p className="text-sm text-text-2">{selected.siteUrl}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button disabled={busy} onClick={() => void send("PUT", { integrationId: selected.id, action: "rotar" }, "API Key rotada. Cópiala ahora.")} className="inline-flex items-center gap-1 rounded-sm border px-3 py-2 text-sm"><KeyRound size={14} /> Rotar API Key</button>
                  <button disabled={busy} onClick={() => void send("PATCH", { integrationId: selected.id, status: selected.status === "activa" ? "desconectada" : "activa" }, "Estado actualizado.")} className="rounded-sm border px-3 py-2 text-sm">{selected.status === "activa" ? "Suspender" : "Activar"}</button>
                  <button disabled={busy} onClick={() => void send("DELETE", { integrationId: selected.id }, "Evento de prueba enviado.")} className="rounded-sm border px-3 py-2 text-sm">Probar webhook</button>
                  <button disabled={busy} onClick={() => void send("PUT", { integrationId: selected.id, action: "revocar" }, "Integración revocada.")} className="rounded-sm border border-red-300 px-3 py-2 text-sm text-red-700">Revocar</button>
                </div>
              </div>
              <div className="mt-4 flex gap-4 border-b text-sm">
                {(["general", "permisos", "actividad"] as const).map((tab) => (
                  <button key={tab} onClick={() => setDetailTab(tab)} className={`pb-2 capitalize ${detailTab === tab ? "border-b-2 border-brand font-semibold" : "text-text-2"}`}>{tab}</button>
                ))}
              </div>
              {detailTab === "general" ? (
                <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
                  {[["ID público", selected.publicId], ["Entorno", selected.environment], ["Campos autorizados", selected.fields.join(", ")], ["Reglas", JSON.stringify(selected.publishRules)], ["Webhook", selected.webhookUrl ?? "pendiente"], ["Plugin reportado", String((selected.publishRules as Record<string, unknown>).pluginVersion ?? "—")]].map(([label, value]) => (
                    <div key={label}><dt className="text-text-3">{label}</dt><dd className="break-all font-medium">{value}</dd></div>
                  ))}
                </dl>
              ) : null}
              {detailTab === "permisos" ? (
                <div className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
                  {state.catalog.permissions.map((p) => (
                    <div key={p} className="flex items-center justify-between rounded-sm border px-3 py-2">
                      <span>{p}</span>
                      <span className={selected.permissions.includes(p) ? "text-green-700" : "text-text-3"}>{selected.permissions.includes(p) ? "Concedido" : "Restringido"}</span>
                    </div>
                  ))}
                </div>
              ) : null}
              {detailTab === "actividad" ? (
                <div className="mt-4 max-h-72 overflow-auto text-xs">
                  {state.audit.filter((a) => a.integrationId === selected.id).slice(0, 40).map((a, idx) => (
                    <p key={idx} className="border-b py-1.5">{fmt(a.createdAt)} · {a.method} {a.endpoint} · {a.statusCode} · {a.permission ?? "—"}</p>
                  ))}
                  {state.audit.filter((a) => a.integrationId === selected.id).length === 0 ? <p className="text-text-3">Sin actividad registrada.</p> : null}
                </div>
              ) : null}
              <p className="mt-4 text-xs text-text-3">ID de integración: <code>{key?.keyPrefix ?? "—"}…</code> · Último uso {fmt(key?.lastUsedAt)}</p>
            </section>
          ) : null}

          <section className="rounded-md border border-line bg-surface p-5">
            <button onClick={() => setAdvanced(!advanced)} className="flex w-full items-center justify-between text-left">
              <span className="font-semibold">Configuración avanzada y documentación API</span>
              <ChevronRight size={16} className={advanced ? "rotate-90 transition-transform" : "transition-transform"} />
            </button>
            {advanced ? (
              <div className="mt-4 space-y-3 text-sm">
                <p><strong>Base API:</strong> <code>{state.crmUrl}/api/connect/v1</code> · <strong>Auth:</strong> <code>X-API-Key</code></p>
                <p><code>GET /integrations</code> · <code>GET /inventory?limit&amp;offset&amp;operation</code> · <code>GET /inventory/id</code> · <code>POST /webhooks/register</code> · <code>POST /report</code></p>
                <p className="text-text-2">Errores: 401 credenciales inválidas, 403 permiso no concedido, 422 validación, 429 límite de solicitudes. No existen operaciones de escritura de propiedades expuestas a WordPress.</p>
                <div className="max-h-56 overflow-auto rounded-sm bg-accent p-3 text-xs">
                  {state.audit.slice(0, 30).map((a, idx) => <p key={idx}>{fmt(a.createdAt)} · {a.method} {a.endpoint} · {a.statusCode}</p>)}
                </div>
              </div>
            ) : null}
          </section>
        </>
      ) : null}

      {wizard !== null ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true">
          <div className="max-h-[92vh] w-full max-w-2xl overflow-auto rounded-md bg-surface p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4">
              <div><p className="text-[11px] uppercase tracking-wide text-text-3">Asistente de vinculación</p><h2 className="text-xl font-semibold">{step.title}</h2></div>
              <button onClick={() => { setWizard(null); setCreds(null); }} aria-label="Cerrar"><X size={18} /></button>
            </div>
            <div className="mt-4 flex flex-wrap gap-1">
              {STEPS.map((s, i) => (
                <button key={s.title} onClick={() => setWizard(i)} disabled={i > 0 && !creds && i >= 3}
                  className={`rounded-full px-2.5 py-1 text-[11px] ${i === wizard ? "bg-brand text-white" : i < wizard ? "bg-green-100 text-green-800" : "bg-accent text-text-3"}`}>
                  {i + 1}
                </button>
              ))}
            </div>
            <p className="mt-4 text-sm text-text-2">{step.hint}</p>

            {wizard === 0 ? (
              <div className="mt-5 rounded-sm border border-line p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div><p className="font-semibold">{state?.plugin.name ?? "Lumark Connect"} v{state?.plugin.version ?? "2.0.0"}</p><p className="text-xs text-text-2">WordPress {state?.plugin.requiresWordPress} · PHP {state?.plugin.requiresPHP} · {Math.round((state?.plugin.sizeBytes ?? 0) / 1024)} KB</p></div>
                  {state?.plugin.downloadUrl ? <a href={state.plugin.downloadUrl} download className="inline-flex items-center gap-1 rounded-sm bg-brand px-3 py-2 text-sm text-white"><Download size={14} /> Descargar ZIP</a> : null}
                </div>
                <ol className="mt-3 list-inside list-decimal text-sm text-text-2"><li>WordPress → Plugins → Añadir nuevo.</li><li>Subir plugin → selecciona el ZIP.</li><li>Instalar y activar Lumark Connect.</li></ol>
              </div>
            ) : null}

            {wizard === 1 ? (
              <div className="mt-5 space-y-3">
                <label className="block text-sm font-medium">Nombre de la integración<input className="mt-1 w-full rounded-sm border bg-background px-3 py-2" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Sitio principal" /></label>
                <label className="block text-sm font-medium">Dominio del sitio WordPress<input className="mt-1 w-full rounded-sm border bg-background px-3 py-2" value={form.siteUrl} onChange={(e) => setForm({ ...form, siteUrl: e.target.value })} placeholder="https://lumarkpropiedades.com" /></label>
                <button disabled={busy || !form.name || !form.siteUrl} onClick={async () => {
                  const res = await send("POST", { name: form.name, siteUrl: form.siteUrl, environment: form.environment, permissions: form.permissions, fields: form.fields }, "Integración creada.");
                  if (res) { setWizard(2); }
                }} className="rounded-sm bg-brand px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Crear integración</button>
              </div>
            ) : null}

            {wizard === 2 ? (
              <div className="mt-5 space-y-2">
                <p className="text-xs text-text-3">Permisos concedidos por defecto: lectura de inventario, fotos, precios y webhooks. La escritura permanece deshabilitada.</p>
                {state?.catalog.permissions.map((p) => (
                  <label key={p} className="flex items-center gap-2 rounded-sm border px-3 py-2 text-sm">
                    <input type="checkbox" checked={form.permissions.includes(p)} onChange={(e) => setForm({ ...form, permissions: e.target.checked ? [...form.permissions, p] : form.permissions.filter((x) => x !== p) })} />
                    {p}
                  </label>
                ))}
                <div className="flex gap-2 pt-2">
                  <button disabled={busy || !selected} onClick={() => void send("PATCH", { integrationId: selected?.id, permissions: form.permissions }, "Permisos actualizados.")} className="rounded-sm bg-brand px-4 py-2 text-sm font-semibold text-white">Guardar permisos</button>
                  <button onClick={() => setWizard(3)} className="rounded-sm border px-4 py-2 text-sm">Continuar</button>
                </div>
              </div>
            ) : null}

            {wizard === 3 ? (
              <div className="mt-5 space-y-3">
                {creds ? (
                  <>
                    <div className="rounded-sm border border-line p-3"><p className="text-xs text-text-3">URL del CRM</p><div className="flex items-center justify-between gap-2"><code className="break-all text-sm">{state?.crmUrl}</code><button onClick={() => void copy(state?.crmUrl ?? "", "URL")} className="inline-flex items-center gap-1 text-sm text-brand-text"><Copy size={14} /> Copiar</button></div></div>
                    <div className="rounded-sm border border-line p-3"><p className="text-xs text-text-3">API Key</p><div className="flex items-center justify-between gap-2"><code className="break-all text-sm">{creds.apiKey}</code><button onClick={() => void copy(creds.apiKey, "API Key")} className="inline-flex items-center gap-1 text-sm text-brand-text"><Copy size={14} /> Copiar</button></div></div>
                    <p className="text-xs text-text-3">Guárdala en un lugar seguro: no se volverá a mostrar completa. Puedes rotarla desde el detalle del sitio.</p>
                  </>
                ) : <p className="text-sm text-text-2">Primero crea una integración en el paso 2.</p>}
              </div>
            ) : null}

            {wizard === 4 ? (
              <ol className="mt-5 list-inside list-decimal space-y-2 text-sm text-text-2">
                <li>Entra a Lumark Connect en tu WordPress.</li>
                <li>Pega la URL del CRM y la API Key.</li>
                <li>Pulsa <strong>Conectar con Lumark CRM</strong>.</li>
                <li>El plugin descubre permisos, registra su webhook y sincroniza.</li>
              </ol>
            ) : null}

            {wizard === 5 ? (
              <div className="mt-5 space-y-2 text-sm">
                <p>Estado basado en actividad real del sitio:</p>
                <div className="rounded-sm border border-line p-3">
                  <p>API Key: <strong>{key?.lastUsedAt ? "utilizada " + fmt(key.lastUsedAt) : "sin uso registrado"}</strong></p>
                  <p>Webhooks: <strong>{state?.events.filter((e) => e.integrationId === selectedId).length ?? 0} eventos</strong></p>
                  <p>Permisos concedidos: <strong>{selected?.permissions.length ?? 0}</strong></p>
                </div>
                {!key?.lastUsedAt ? <p className="text-xs text-text-3">Cuando WordPress se conecte, verás aquí la primera solicitud autenticada.</p> : null}
              </div>
            ) : null}

            {wizard === 6 ? (
              <div className="mt-5 text-sm">
                <p>Última sincronización reportada por el sitio: <strong>{fmt(selected?.lastSyncAt)}</strong>.</p>
                <p className="mt-1 text-text-2">Propiedades reportadas: <strong>{String((selected?.publishRules as Record<string, unknown>)?.propiedadesSincronizadas ?? "—")}</strong></p>
              </div>
            ) : null}

            {wizard === 7 ? (
              <div className="mt-5 text-sm">
                <p>En WordPress abre <strong>Lumark Connect → Shortcodes</strong>, elige los filtros y copia el shortcode generado:</p>
                <pre className="mt-2 overflow-auto rounded-sm bg-accent p-3 text-xs">{'[lumark_inventory]\n[lumark_inventory operation="venta" columns="3" filters="true"]'}</pre>
              </div>
            ) : null}

            <div className="mt-6 flex justify-between gap-2">
              <button disabled={wizard === 0} onClick={() => setWizard(wizard - 1)} className="rounded-sm border px-4 py-2 text-sm">Anterior</button>
              <button disabled={wizard === STEPS.length - 1} onClick={() => setWizard(wizard + 1)} className="inline-flex items-center gap-1 rounded-sm border px-4 py-2 text-sm">Siguiente <ChevronRight size={14} /></button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
