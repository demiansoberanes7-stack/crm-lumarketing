"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, CircleAlert, Clipboard, Loader2 } from "lucide-react";

type Catalog = {
  permissions: string[];
  fields: string[];
  events: string[];
};

type Integration = {
  id: string;
  publicId: string;
  name: string;
  siteUrl: string;
  environment: string;
  description: string | null;
  status: string;
  permissions: string[];
  fields: string[];
  publishRules: Record<string, unknown>;
  webhookUrl: string | null;
  webhookEvents: string[];
  hasWebhookSecret: boolean;
  lastSyncAt: string | null;
};

type State = {
  dashboard: {
    total: number; activas: number; desconectadas: number; revocadas: number;
    solicitudes: number; errores: number; webhooksEnviados: number; webhooksPendientes: number;
  };
  integrations: Integration[];
  keys: Array<{ integrationId: string; keyPrefix: string; name: string; lastUsedAt: string | null; revokedAt: string | null }>;
  events: Array<{ integrationId: string; status: string; eventType: string; createdAt: string }>;
  audit: Array<{ integrationId: string | null; method: string; endpoint: string; statusCode: number; permission: string | null; createdAt: string }>;
  catalog: Catalog;
};

const STEPS = [
  "Descargar el plugin", "Instalar en WordPress", "Crear integración",
  "Generar credenciales", "Configurar WordPress", "Vincular webhooks",
  "Verificar conexión", "Sincronizar inventario", "Publicar inventario",
];

const STEP_HELP = [
  "Descarga el ZIP desde esta misma pantalla y guárdalo en tu equipo.",
  "En WordPress: Plugins → Añadir nuevo → Subir plugin → elige el ZIP → Instalar y activar.",
  "Completa el nombre, dominio y permisos; el CRM será la autoridad.",
  "Copia la API Key, API Secret, ID de integración y Webhook Secret. Se muestran una sola vez.",
  "En WordPress entra a Lumark Connect → Conexión API y pega los valores generados.",
  "Copia la URL del receptor desde WordPress y pégala aquí; elige los eventos.",
  "Usa «Probar conexión» en ambos sistemas. La respuesta debe ser 200.",
  "Ejecuta la sincronización inicial desde WordPress y comprueba el inventario aquí.",
  "Genera el shortcode en WordPress con el generador visual del plugin.",
];

export function IntegrationsClient() {
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [form, setForm] = useState({ name: "", siteUrl: "", environment: "produccion", permissions: ["inventory.read", "property.read"], fields: ["name", "descripcion", "precio", "fotoPrincipal", "caracteristicas"] });

  const load = useCallback(async () => {
    const res = await fetch("/api/settings/integrations", { cache: "no-store" });
    if (!res.ok) { setError("No se pudo cargar el módulo de integraciones"); return; }
    const data = await res.json() as State;
    setState(data);
    setSelected((prev) => prev ?? data.integrations[0]?.id ?? null);
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function send(method: "POST" | "PATCH" | "PUT" | "DELETE", body: unknown) {
    setBusy(true); setError(null); setNotice(null);
    try {
      const res = await fetch("/api/settings/integrations", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error?.message ?? "La operación falló");
      await load();
      if (data.credentials) setNotice("Credenciales generadas. Cópialas ahora: no se volverán a mostrar.");
      return data;
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); return null; }
    finally { setBusy(false); }
  }

  async function copy(value: string, label: string) {
    await navigator.clipboard.writeText(value);
    setNotice(`${label} copiado al portapapeles.`);
  }

  const integration = state?.integrations.find((i) => i.id === selected) ?? null;
  const catalog = state?.catalog ?? { permissions: [], fields: [], events: [] };

  return (
    <div data-module="lumark-connect" className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-text-3">Integraciones · WordPress</p>
          <h1 className="text-2xl font-semibold">Lumark Connect</h1>
          <p className="text-sm text-text-2">El CRM es la fuente autorizada del inventario. Cada sitio tiene credenciales, permisos y registros propios.</p>
        </div>
        <a href="/plugin/lumark-connect.zip" download className="rounded-sm bg-brand px-4 py-2 text-sm font-semibold text-white">Descargar Lumark Connect</a>
      </header>

      {error ? <div role="alert" className="flex items-center gap-2 rounded-sm border border-red-300 bg-red-50 p-3 text-sm text-red-700"><CircleAlert size={16} />{error}</div> : null}
      {notice ? <div role="status" className="flex items-center gap-2 rounded-sm border border-green-300 bg-green-50 p-3 text-sm text-green-700"><CheckCircle2 size={16} />{notice}</div> : null}
      {!state ? <div className="flex items-center gap-2 p-6 text-sm text-text-2"><Loader2 className="animate-spin" size={16} />Cargando…</div> : null}

      {state ? <>
        <section data-connect-dashboard className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            ["Sitios vinculados", state.dashboard.total], ["Activas", state.dashboard.activas],
            ["Desconectadas", state.dashboard.desconectadas], ["Revocadas", state.dashboard.revocadas],
            ["Solicitudes API", state.dashboard.solicitudes], ["Errores", state.dashboard.errores],
            ["Webhooks enviados", state.dashboard.webhooksEnviados], ["Webhooks pendientes", state.dashboard.webhooksPendientes],
          ].map(([label, value]) => (
            <div key={String(label)} className="rounded-sm border p-3">
              <p className="text-[11px] uppercase tracking-wide text-text-3">{label}</p>
              <p className="text-xl font-semibold">{String(value)}</p>
            </div>
          ))}
        </section>

        <div className="grid gap-6 lg:grid-cols-2">
          <section className="space-y-3 rounded-sm border p-4">
            <h2 className="font-semibold">Nueva integración</h2>
            <label className="block text-sm">Nombre<input className="mt-1 w-full rounded-sm border bg-background px-3 py-2" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
            <label className="block text-sm">Dominio del sitio<input className="mt-1 w-full rounded-sm border bg-background px-3 py-2" placeholder="https://ejemplo.com" value={form.siteUrl} onChange={(e) => setForm({ ...form, siteUrl: e.target.value })} /></label>
            <label className="block text-sm">Entorno<select className="mt-1 w-full rounded-sm border bg-background px-3 py-2" value={form.environment} onChange={(e) => setForm({ ...form, environment: e.target.value })}><option value="local">Local</option><option value="pruebas">Pruebas</option><option value="produccion">Producción</option></select></label>
            <fieldset className="space-y-1 text-sm">
              <legend className="font-medium">Permisos concedidos</legend>
              {catalog.permissions.map((p) => <label key={p} className="flex items-center gap-2"><input type="checkbox" checked={form.permissions.includes(p)} onChange={(e) => setForm({ ...form, permissions: e.target.checked ? [...form.permissions, p] : form.permissions.filter((x) => x !== p) })} />{p}</label>)}
            </fieldset>
            <fieldset className="space-y-1 text-sm">
              <legend className="font-medium">Campos públicos</legend>
              {catalog.fields.map((f) => <label key={f} className="flex items-center gap-2"><input type="checkbox" checked={form.fields.includes(f)} onChange={(e) => setForm({ ...form, fields: e.target.checked ? [...form.fields, f] : form.fields.filter((x) => x !== f) })} />{f}</label>)}
            </fieldset>
            <button disabled={busy || !form.name || !form.siteUrl || !form.permissions.length} onClick={() => void send("POST", form)} className="rounded-sm bg-brand px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Crear integración</button>
          </section>

          <section className="space-y-3 rounded-sm border p-4">
            <h2 className="font-semibold">Sitios vinculados</h2>
            {state.integrations.length === 0 ? <p className="text-sm text-text-2">Todavía no hay integraciones.</p> : null}
            {state.integrations.map((i) => (
              <button key={i.id} onClick={() => setSelected(i.id)} data-integration={i.publicId} className={`block w-full rounded-sm border p-3 text-left text-sm ${selected === i.id ? "border-brand bg-brand-tint" : ""}`}>
                <span className="font-semibold">{i.name}</span> <span className="text-text-3">· {i.environment}</span>
                <span className="block text-text-2">{i.siteUrl}</span>
                <span className="mt-1 inline-block rounded-full bg-accent px-2 py-0.5 text-xs">{i.status}</span>
              </button>
            ))}
          </section>
        </div>

        {integration ? <section className="space-y-4 rounded-sm border p-4">
          <h2 className="font-semibold">Configurar {integration.name}</h2>
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="space-y-3">
              <label className="block text-sm">URL del receptor de webhooks<input className="mt-1 w-full rounded-sm border bg-background px-3 py-2" defaultValue={integration.webhookUrl ?? ""} id="connect-webhook-url" /></label>
              <div className="flex flex-wrap gap-2">
                <button disabled={busy} className="rounded-sm border px-3 py-2 text-sm" onClick={() => void send("PATCH", { integrationId: integration.id, webhookUrl: (document.getElementById("connect-webhook-url") as HTMLInputElement).value || null })}>Guardar webhook</button>
                <button disabled={busy} className="rounded-sm border px-3 py-2 text-sm" onClick={() => void send("PATCH", { integrationId: integration.id, status: integration.status === "activa" ? "desconectada" : "activa" })}>{integration.status === "activa" ? "Desconectar" : "Reactivar"}</button>
                <button disabled={busy} className="rounded-sm border px-3 py-2 text-sm" onClick={() => void send("PUT", { integrationId: integration.id, action: "rotar" })}>Rotar credenciales</button>
                <button disabled={busy} className="rounded-sm border px-3 py-2 text-sm" onClick={() => void send("DELETE", { integrationId: integration.id })}>Enviar evento de prueba</button>
              </div>
              <div className="text-sm">
                <p className="font-medium">Permisos del sitio</p>
                <p className="text-text-2">{integration.permissions.join(", ") || "(ninguno)"}</p>
                <p className="mt-2 font-medium">Campos publicables</p>
                <p className="text-text-2">{integration.fields.join(", ") || "(ninguno)"}</p>
              </div>
            </div>
            <div className="space-y-2 text-sm">
              <p className="font-medium">URL base de la API</p>
              <code className="block rounded-sm bg-accent p-2 text-xs">/api/connect/v1</code>
              <p className="font-medium">ID de integración</p>
              <button className="flex items-center gap-2 rounded-sm border px-2 py-1 text-left" onClick={() => void copy(integration.publicId, "ID")}><Clipboard size={14} />{integration.publicId}</button>
              <p className="font-medium">Eventos disponibles</p>
              <p className="text-text-2">{catalog.events.join(", ")}</p>
              <p className="font-medium">Eventos suscritos</p>
              <p className="text-text-2">{integration.webhookEvents.join(", ") || "(ninguno)"}</p>
            </div>
          </div>
        </section> : null}

        <section className="rounded-sm border p-4">
          <div className="flex items-center justify-between"><h2 className="font-semibold">Asistente de vinculación</h2><span className="text-sm text-text-2">Paso {step + 1} de {STEPS.length}</span></div>
          <ol className="mt-3 flex flex-wrap gap-2">{STEPS.map((s, i) => <li key={s}><button onClick={() => setStep(i)} className={`rounded-full px-3 py-1 text-xs ${step === i ? "bg-brand text-white" : "bg-accent"}`}>{i + 1}. {s}</button></li>)}</ol>
          <div className="mt-3 rounded-sm bg-accent p-4">
            <h3 className="font-semibold">Paso {step + 1}: {STEPS[step]}</h3>
            <p className="mt-1 text-sm">{STEP_HELP[step]}</p>
            {step === 0 ? <a href="/plugin/lumark-connect.zip" download className="mt-2 inline-block rounded-sm bg-brand px-3 py-2 text-sm text-white">Descargar ZIP</a> : null}
            {step === 3 ? <p className="mt-2 text-sm text-text-2">Selecciona una integración para rotar o emitir credenciales; los valores se muestran una sola vez.</p> : null}
          </div>
          <div className="mt-3 flex gap-2"><button disabled={step === 0} className="rounded-sm border px-3 py-2 text-sm" onClick={() => setStep(step - 1)}>Anterior</button><button disabled={step === STEPS.length - 1} className="rounded-sm border px-3 py-2 text-sm" onClick={() => setStep(step + 1)}>Siguiente</button></div>
        </section>

        <section className="rounded-sm border p-4">
          <h2 className="font-semibold">Documentación API</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
            <li>Base: <code>/api/connect/v1</code> · Autenticación: <code>X-API-Key</code> y <code>X-API-Secret</code>.</li>
            <li><code>GET /inventory?limit=24&amp;offset=0&amp;operation=venta&amp;tipo=inmueble&amp;featured=true&amp;order=precio_asc</code> — requiere <code>inventory.read</code>.</li>
            <li><code>GET /inventory/[id]</code> — requiere <code>property.read</code>.</li>
            <li><code>GET /integrations</code> — estado de la conexión.</li>
            <li><code>POST /webhooks/[id]</code> — firma <code>X-Lumark-Signature: sha256=HMAC(timestamp.body)</code>; dedup por <code>X-Lumark-Delivery</code>.</li>
            <li>Errores: 401 credenciales, 403 permiso no concedido, 422 validación, 429 límite de solicitudes.</li>
            <li>Escritura/eliminación: deshabilitadas. El CRM no expone operaciones de escritura al sitio público.</li>
          </ul>
        </section>

        <section className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-sm border p-4">
            <h2 className="font-semibold">Registro de actividad</h2>
            <div className="mt-2 max-h-72 overflow-auto text-xs">
              {state.audit.map((a, i) => <p key={i} className="border-b py-1">{new Date(a.createdAt).toLocaleString("es-MX")} · {a.method} {a.endpoint} · {a.statusCode} · {a.permission ?? "—"}</p>)}
            </div>
          </div>
          <div className="rounded-sm border p-4">
            <h2 className="font-semibold">Eventos</h2>
            <div className="mt-2 max-h-72 overflow-auto text-xs">
              {state.events.map((e, i) => <p key={i} className="border-b py-1">{new Date(e.createdAt).toLocaleString("es-MX")} · {e.eventType} · {e.status}</p>)}
            </div>
          </div>
        </section>
      </> : null}
    </div>
  );
}
