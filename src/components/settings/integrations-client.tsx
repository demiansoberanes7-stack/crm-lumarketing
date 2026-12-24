"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, Check, Copy, Download, Globe2, Loader2, ShieldCheck } from "lucide-react";
import { CONNECT_DEFAULT_FIELDS, CONNECT_DEFAULT_PERMISSIONS, CONNECT_WRITE_PERMISSIONS } from "@/lib/connect/contract";
import { WordPressPanelCrmClient } from "@/components/settings/wordpress-panel-crm-client";
import { confirmAction } from "@/components/ui/confirm";

type Integration = {
  id: string; publicId: string; name: string; siteUrl: string; environment: string;
  description: string | null; status: string; permissions: string[]; fields: string[];
  publishRules: Record<string, unknown>; webhookUrl: string | null; webhookEvents: string[];
  hasWebhookSecret: boolean; lastSyncAt: string | null; createdAt: string;
};

type CatalogProduct = { id: string; name: string; tipo: "producto" | "inmueble"; estado: string; categoria: string };
type PublishRules = { modo?: string; tipos?: string[]; categorias?: string[]; seleccionados?: string[] } & Record<string, unknown>;

type State = {
  crmUrl: string;
  source: {
    organizationName: string;
    businessName: string;
    propertiesCount: number;
    otherProductsCount: number;
    sampleProperties: string[];
  };
  catalog: { products: CatalogProduct[] };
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

function PublicationRulesEditor({
  integration,
  products,
  busy,
  onSave,
}: {
  integration: Integration;
  products: CatalogProduct[];
  busy: boolean;
  onSave: (rules: PublishRules) => void;
}) {
  const current = integration.publishRules as PublishRules;
  const [types, setTypes] = useState<string[]>(Array.isArray(current.tipos) ? current.tipos : ["inmueble"]);
  const [categories, setCategories] = useState<string[]>(Array.isArray(current.categorias) ? current.categorias : []);
  const [mode, setMode] = useState<"todas" | "seleccionados">(current.modo === "seleccionados" ? "seleccionados" : "todas");
  const [selected, setSelected] = useState<string[]>(Array.isArray(current.seleccionados) ? current.seleccionados : []);
  const rulesKey = JSON.stringify(current);

  useEffect(() => {
    const rules = integration.publishRules as PublishRules;
    setTypes(Array.isArray(rules.tipos) ? rules.tipos : ["inmueble"]);
    setCategories(Array.isArray(rules.categorias) ? rules.categorias : []);
    setMode(rules.modo === "seleccionados" ? "seleccionados" : "todas");
    setSelected(Array.isArray(rules.seleccionados) ? rules.seleccionados : []);
    // rulesKey captures updates after a successful API save/reload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [integration.id, rulesKey]);

  const candidates = products.filter((product) => types.includes(product.tipo));
  const availableCategories = [...new Set(candidates.map((product) => product.categoria))].sort((a, b) => a.localeCompare(b, "es"));
  const categoryFiltered = categories.length
    ? candidates.filter((product) => categories.includes(product.categoria))
    : candidates;
  const selectedCandidates = selected.filter((id) => categoryFiltered.some((product) => product.id === id));

  function toggle(values: string[], value: string, setValues: (next: string[]) => void) {
    setValues(values.includes(value) ? values.filter((item) => item !== value) : [...values, value]);
  }

  return (
    <details className="mt-3 rounded-sm border border-line bg-background p-3">
      <summary className="cursor-pointer text-sm font-semibold">Configurar productos y categorías visibles</summary>
      <div className="mt-3 space-y-4">
        <fieldset className="space-y-2">
          <legend className="text-xs font-semibold text-text-2">Tipos de inventario</legend>
          {[{ id: "inmueble", label: "Propiedades e inmuebles" }, { id: "producto", label: "Productos y servicios" }].map((item) => (
            <label key={item.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={types.includes(item.id)} onChange={() => toggle(types, item.id, setTypes)} />
              {item.label}
            </label>
          ))}
        </fieldset>

        <fieldset className="space-y-2">
          <legend className="text-xs font-semibold text-text-2">Categorías (vacío = todas)</legend>
          {availableCategories.length ? availableCategories.map((category) => (
            <label key={category} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={categories.includes(category)} onChange={() => toggle(categories, category, setCategories)} />
              {category}
            </label>
          )) : <p className="text-xs text-text-3">No hay categorías para los tipos seleccionados. En el catálogo, añade “Categoría” a productos o “Subtipo” a inmuebles.</p>}
        </fieldset>

        <fieldset className="space-y-2">
          <legend className="text-xs font-semibold text-text-2">Selección de productos</legend>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" name={`publish-mode-${integration.id}`} checked={mode === "todas"} onChange={() => setMode("todas")} />
            Todos los productos que coincidan con los filtros
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" name={`publish-mode-${integration.id}`} checked={mode === "seleccionados"} onChange={() => setMode("seleccionados")} />
            Solo registros elegidos
          </label>
          {mode === "seleccionados" ? (
            <div className="max-h-48 space-y-1 overflow-y-auto rounded-sm border border-line p-2">
              {categoryFiltered.map((product) => (
                <label key={product.id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={selected.includes(product.id)} onChange={() => toggle(selected, product.id, setSelected)} />
                  <span>{product.name}</span>
                  <span className="ml-auto text-xs text-text-3">{product.categoria}</span>
                </label>
              ))}
              {!categoryFiltered.length ? <p className="text-xs text-text-3">No hay productos que coincidan con los filtros seleccionados.</p> : null}
            </div>
          ) : null}
        </fieldset>

        <p className="text-xs text-text-3">La selección se aplica a todos los shortcodes de este sitio. El inventario del CRM no se modifica.</p>
        <button
          type="button"
          disabled={busy || types.length === 0 || (mode === "seleccionados" && selectedCandidates.length === 0)}
          onClick={() => onSave({
            ...current,
            modo: mode,
            tipos: types,
            categorias: categories,
            seleccionados: mode === "seleccionados" ? selectedCandidates : [],
          })}
          className="rounded-sm bg-brand px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
        >Guardar publicación</button>
      </div>
    </details>
  );
}

export function IntegrationsClient() {
  const [state, setState] = useState<State | null>(null);
  const [siteUrl, setSiteUrl] = useState("");
  const [credentials, setCredentials] = useState<Credentials | null>(null);
  const [editingSiteId, setEditingSiteId] = useState<string | null>(null);
  const [editingSiteUrl, setEditingSiteUrl] = useState("");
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
          : data?.error?.code === "connect_schema_missing" ? "La base del CRM necesita la migración 0101 de WordPress Connect."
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

  async function request(method: "POST" | "PUT" | "PATCH" | "DELETE", body: unknown, message: string) {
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

  function beginEditSite(integration: Integration) {
    setEditingSiteId(integration.id);
    setEditingSiteUrl(integration.siteUrl);
  }

  return (
    <div data-module="lumark-connect" className="space-y-6 pb-10">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-text-3">Integraciones · WordPress</p>
          <h2 className="mt-1 flex items-center gap-2 text-2xl font-semibold">WordPress Panel CRM <ShieldCheck size={20} className="text-brand-text" /></h2>
          <p className="mt-1 max-w-2xl text-sm text-text-2">Un solo plugin para publicar inventario y mostrar el panel individual del CRM. Configura sitios, permisos, inventario, diseño y claves personales desde aquí.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {state?.plugin.downloadUrl ? (
            <a href={state.plugin.downloadUrl} download className="inline-flex items-center gap-2 rounded-sm border px-4 py-2 text-sm font-semibold">
              <Download size={16} /> Descargar plugin
            </a>
          ) : null}
        </div>
      </header>

      {error ? <div role="alert" className="flex items-center gap-2 rounded-sm border border-danger-soft bg-danger-tint p-3 text-sm text-danger-text"><AlertCircle size={16} />{error}</div> : null}
      {notice ? <div role="status" className="flex items-center gap-2 rounded-sm border border-success-soft bg-success-tint p-3 text-sm text-success-text"><Check size={16} />{notice}</div> : null}
      {loadError ? <div role="alert" className="space-y-2 rounded-sm border p-3 text-sm"><p>{loadError}</p><button type="button" onClick={() => void load()} className="rounded-sm border px-3 py-1">Reintentar</button></div> : null}
      {loading && !state && !loadError ? <div role="status" className="flex items-center gap-2 p-8 text-sm text-text-2"><Loader2 className="animate-spin" size={16} />Cargando WordPress Panel CRM…</div> : null}

      {state ? (
        <>
          <section className="rounded-md border border-line bg-surface p-5">
            <h2 className="text-lg font-semibold">Conectar un sitio</h2>
            <p className="mt-1 text-sm text-text-2">Registra la dirección de tu web. Recibirás una clave lmkp1 para conectar inventario y panel con el alcance de tu usuario CRM.</p>
            <div className="mt-4 grid gap-3 rounded-sm border border-line bg-background p-4 sm:grid-cols-3">
              <div>
                <p className="text-xs text-text-3">Organización de origen</p>
                <p className="font-semibold">{state.source.businessName || state.source.organizationName || "Sin nombre"}</p>
                {state.source.businessName && state.source.organizationName ? <p className="text-xs text-text-3">{state.source.organizationName}</p> : null}
              </div>
              <div>
                <p className="text-xs text-text-3">Inmuebles en esta organización</p>
                <p className="font-semibold">{state.source.propertiesCount}</p>
              </div>
              <div>
                <p className="text-xs text-text-3">Otros productos/servicios disponibles</p>
                <p className="font-semibold">{state.source.otherProductsCount}</p>
              </div>
              {state.source.sampleProperties.length ? (
                <p className="text-xs text-text-2 sm:col-span-3">
                  Ejemplos que recibirá WordPress: {state.source.sampleProperties.join(" · ")}. Confirma que pertenezcan a la web antes de generar la clave; esta queda vinculada a esta organización.
                </p>
              ) : (
                <p className="text-xs font-medium text-warning-text sm:col-span-3">
                  Esta organización no tiene inmuebles. Después de conectar podrás elegir productos o servicios desde las reglas de publicación.
                </p>
              )}
            </div>
            <div className="mt-4 flex flex-col gap-3 sm:flex-row">
              <label className="flex-1 text-sm font-medium">
                <span className="mb-1 block">URL del sitio WordPress</span>
                <input
                  type="url"
                  value={siteUrl}
                  onChange={(event) => setSiteUrl(event.target.value)}
                  placeholder="https://tu-dominio-wordpress.com"
                  className="w-full rounded-sm border bg-background px-3 py-2"
                />
              </label>
              <button
                disabled={busy || !siteUrl.trim()}
                onClick={() => void request("POST", { siteUrl: siteUrl.trim() }, "Sitio registrado. Copia la clave de conexión.")}
                className="self-end rounded-sm bg-brand px-5 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {busy ? "Generando…" : "Generar clave de acceso"}
              </button>
            </div>
            <p className="mt-2 text-xs text-text-3">
              Permisos: leer inventario, fotos y precios, y crear prospectos, tareas y ofertas. No puede editar ni borrar. Campos públicos: {CONNECT_DEFAULT_FIELDS.length}. Permisos concedidos: {CONNECT_DEFAULT_PERMISSIONS.length}.
            </p>
          </section>

          {credentials ? (
            <section className="rounded-md border border-success-soft bg-success-tint p-5">
              <h2 className="text-lg font-semibold text-success-text">Tu clave única de acceso</h2>
              <p className="mt-1 text-sm text-success-text">Cópiala y pégala en WordPress Panel CRM → Conexión. Esta misma clave permite publicar el inventario y vincular tu panel personal.</p>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-sm border border-success-soft bg-white p-3">
                <code className="break-all text-sm">{credentials.connectionKey}</code>
                <button onClick={() => void copy(credentials.connectionKey, "Clave de acceso")} className="inline-flex items-center gap-1 text-sm font-semibold text-brand-text">
                  <Copy size={14} /> Copiar
                </button>
              </div>
              <p className="mt-2 text-xs text-success-text">Se muestra una sola vez. Guarda la clave en un lugar seguro.</p>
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
                          {editingSiteId === integration.id ? (
                            <div className="mt-2 flex flex-wrap gap-2">
                              <input
                                type="url"
                                value={editingSiteUrl}
                                onChange={(event) => setEditingSiteUrl(event.target.value)}
                                className="min-w-[18rem] flex-1 rounded-sm border bg-background px-3 py-1.5 text-sm"
                                aria-label="URL del sitio WordPress"
                              />
                              <button
                                type="button"
                                disabled={busy || !editingSiteUrl.trim()}
                                onClick={() => void request("PATCH", { integrationId: integration.id, siteUrl: editingSiteUrl.trim() }, "URL del sitio actualizada.").then((result) => {
                                  if (result) setEditingSiteId(null);
                                })}
                                className="rounded-sm bg-brand px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
                              >Guardar URL</button>
                              <button type="button" onClick={() => setEditingSiteId(null)} className="rounded-sm border px-3 py-1.5 text-sm">Cancelar</button>
                            </div>
                          ) : (
                            <p className="truncate text-sm text-text-2">{integration.siteUrl.replace(/\/$/, "")}</p>
                          )}
                        </div>
                        <span className="rounded-full px-2 py-0.5 text-xs font-semibold bg-accent text-text-2">{integration.status}</span>
                      </div>
                      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-3">
                        <span>API Key: {key?.lastUsedAt ? `usada ${fmt(key.lastUsedAt)}` : "sin uso"} · caduca tras 90 días sin usarse</span>
                        <span>Webhook: {lastEvent?.status ?? "pendiente"}</span>
                        <span>Sync: {fmt(integration.lastSyncAt)}</span>
                      </div>
                        <div className="mt-3 flex flex-wrap gap-2">
                          {editingSiteId !== integration.id ? (
                            <button type="button" disabled={busy} onClick={() => beginEditSite(integration)} className="rounded-sm border px-3 py-1.5 text-sm">Cambiar URL</button>
                          ) : null}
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
                              className="rounded-sm border border-danger-soft px-3 py-1.5 text-sm text-danger-text"
                            >Revocar</button>
                          </>
                        ) : null}
                        {integration.status === "revocada" ? (
                          <button
                            disabled={busy}
                            onClick={async () => {
                              const confirmed = await confirmAction({
                                title: `¿Eliminar permanentemente ${integration.name}?`,
                                description: "Se borrarán también sus claves e historial de eventos.",
                                confirmLabel: "Eliminar",
                                tone: "danger",
                              });
                              if (confirmed) void request("PUT", { integrationId: integration.id, action: "eliminar" }, "Acceso e historial eliminados.");
                            }}
                            className="rounded-sm border border-danger-soft px-3 py-1.5 text-sm text-danger-text"
                          >Eliminar</button>
                        ) : null}
                      </div>
                      {integration.status !== "revocada" ? (
                        <label className="mt-3 flex items-start gap-2 rounded-sm border border-line bg-background p-3 text-sm">
                          <input
                            type="checkbox"
                            className="mt-1"
                            disabled={busy}
                            checked={CONNECT_WRITE_PERMISSIONS.every((permission) => integration.permissions.includes(permission))}
                            onChange={(event) => {
                              const base = integration.permissions.filter((permission) => !(CONNECT_WRITE_PERMISSIONS as readonly string[]).includes(permission));
                              const allow = event.target.checked;
                              void request(
                                "PATCH",
                                { integrationId: integration.id, permissions: allow ? [...base, ...CONNECT_WRITE_PERMISSIONS] : base },
                                allow ? "El sitio ya puede enviar datos al CRM." : "El sitio quedó en solo lectura."
                              );
                            }}
                          />
                          <span>
                            <span className="font-semibold">Recibir datos desde WordPress</span>
                            <span className="mt-0.5 block text-xs text-text-3">Activa el formulario de prospectos de la web y los botones del panel para crear prospectos, tareas y ofertas. Cada asesor solo crea a su nombre; nada se edita ni se borra desde WordPress.</span>
                          </span>
                        </label>
                      ) : null}
                      {integration.status !== "revocada" ? (
                        <PublicationRulesEditor
                          integration={integration}
                          products={state.catalog.products}
                          busy={busy}
                          onSave={(publishRules) => void request(
                            "PATCH",
                            { integrationId: integration.id, publishRules },
                            "Publicación del sitio guardada."
                          )}
                        />
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
          <section className="rounded-md border border-line bg-surface p-5" aria-label="Acceso individual del panel CRM">
            <WordPressPanelCrmClient />
          </section>
        </>
      ) : null}
    </div>
  );
}
