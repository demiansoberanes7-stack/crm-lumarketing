"use client";

import { useCallback, useEffect, useState } from "react";
import { Copy, Globe2, KeyRound, ShieldCheck } from "lucide-react";
import { confirmAction } from "@/components/ui/confirm";
import { Loading } from "@/components/ui/loading";

type Integration = { id: string; publicId: string; name: string; siteUrl: string };
type PanelKey = {
  id: string;
  integrationId: string;
  integrationName: string;
  siteUrl: string;
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
};
type PanelState = {
  user: { name: string; email: string; role: string; scope: "admin" | "advisor" };
  integrations: Integration[];
  keys: PanelKey[];
  plugin: { name: string; version: string; downloadUrl: string };
  endpoint: string;
};

const fmt = (value: string | null) =>
  value ? new Date(value).toLocaleString("es-MX", { dateStyle: "short", timeStyle: "short" }) : "sin uso";

export function WordPressPanelCrmClient() {
  const [state, setState] = useState<PanelState | null>(null);
  const [selectedId, setSelectedId] = useState("");
  const [issuedKey, setIssuedKey] = useState<string | null>(null);
  const [issuedExpiry, setIssuedExpiry] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/settings/wordpress-panel-crm", { cache: "no-store" });
      if (!res.ok) {
        setError("No se pudo cargar la configuración del panel.");
        return;
      }
      const data = (await res.json()) as PanelState;
      setState(data);
      setSelectedId((current) => current || data.integrations[0]?.id || "");
    } catch {
      setError("No se pudo conectar con la configuración del panel.");
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function generateKey() {
    if (!selectedId) return;
    const activeKey = state?.keys.find((key) => key.integrationId === selectedId);
    if (activeKey && !(await confirmAction({ title: "¿Reemplazar la clave activa de este sitio?", description: "La clave anterior dejará de funcionar y el plugin deberá conectarse de nuevo.", confirmLabel: "Generar otra clave", tone: "danger" }))) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const res = await fetch("/api/settings/wordpress-panel-crm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ integrationId: selectedId }),
      });
      const data = (await res.json()) as { key?: string; expiresAt?: string; error?: { message?: string } };
      if (!res.ok || !data.key) {
        setError(data.error?.message ?? "No se pudo generar la clave de acceso.");
        return;
      }
      setIssuedKey(data.key);
      setIssuedExpiry(data.expiresAt ?? null);
      await load();
    } catch {
      setError("No se pudo conectar con el CRM para generar la clave.");
    } finally {
      setBusy(false);
    }
  }

  async function revokeKey(integrationId: string) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/settings/wordpress-panel-crm", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ integrationId }),
      });
      if (!res.ok) {
        setError("No se pudo revocar la clave.");
        return;
      }
      setMessage("Clave revocada. El panel de ese sitio dejará de tener acceso.");
      setIssuedKey(null);
      await load();
    } catch {
      setError("No se pudo conectar con el CRM para revocar la clave.");
    } finally {
      setBusy(false);
    }
  }

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setMessage("Clave copiada al portapapeles.");
    } catch {
      setError("Selecciona la clave y cópiala manualmente.");
    }
  }

  if (!state) return <Loading kind="form" rows={4} label="Cargando WordPress Panel CRM…" />;

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-semibold">WordPress Panel CRM</h2>
        <p className="mt-1 text-sm text-text-2">
          Genera una clave de acceso para que el sitio muestre el resumen de tu cuenta del CRM. La clave no es una contraseña: puedes revocarla cuando quieras desde aquí.
        </p>
      </div>

      {error ? <p className="rounded-md border border-danger-soft bg-danger-tint p-3 text-sm text-danger-text">{error}</p> : null}
      {message ? <p className="rounded-md border border-success-soft bg-success-tint p-3 text-sm text-success-text">{message}</p> : null}

      <section className="space-y-4 rounded-md border border-line bg-surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Generar clave de acceso</h2>
            <p className="mt-1 text-sm text-text-2">
              Tu cuenta: <strong>{state.user.name}</strong> · {state.user.scope === "admin" ? "Administrador · toda la organización" : "Asesor · solo tus datos"}
            </p>
          </div>
        </div>

        {state.integrations.length === 0 ? (
          <p className="rounded-md border border-dashed p-5 text-sm text-text-3">
            Primero conecta un sitio en la sección «Conectar un sitio» de esta pantalla.
          </p>
        ) : (
          <>
            <div className="flex flex-col gap-3 sm:flex-row">
              <label className="flex-1 text-sm font-medium">
                <span className="mb-1 block">Sitio WordPress</span>
                <select
                  value={selectedId}
                  onChange={(event) => { setSelectedId(event.target.value); setIssuedKey(null); }}
                  className="w-full rounded-sm border bg-background px-3 py-2"
                >
                  {state.integrations.map((i) => (
                    <option key={i.id} value={i.id}>{i.name}</option>
                  ))}
                </select>
              </label>
              <button
                disabled={busy || !selectedId}
                onClick={() => void generateKey()}
                className="self-end inline-flex items-center gap-2 rounded-sm bg-brand px-5 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                <KeyRound size={15} /> {busy ? "Generando…" : state.keys.some((key) => key.integrationId === selectedId) ? "Reemplazar clave activa" : "Generar clave de acceso"}
              </button>
            </div>
            {state.keys.some((key) => key.integrationId === selectedId) ? (
              <p className="text-xs text-warning-text">Este usuario ya tiene una clave activa. Si el plugin usa esa misma clave para inventario, al reemplazarla tendrás que pegar la nueva en WordPress.</p>
            ) : null}

            {issuedKey ? (
              <div className="rounded-md border border-success-soft bg-success-tint p-4">
                <h3 className="flex items-center gap-2 text-base font-semibold text-success-text">
                  <ShieldCheck size={17} /> Tu clave de acceso
                </h3>
                <p className="mt-1 text-sm text-success-text">
                  Cópiala y pégala en WordPress → WordPress Panel CRM → Clave de acceso. Se muestra una sola vez{issuedExpiry ? ` y vence el ${fmt(issuedExpiry)}` : ""}.
                </p>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-sm border border-success-soft bg-white p-3">
                  <code className="break-all text-sm">{issuedKey}</code>
                  <button onClick={() => void copy(issuedKey)} className="inline-flex items-center gap-1 text-sm font-semibold text-brand-text">
                    <Copy size={14} /> Copiar
                  </button>
                </div>
                <p className="mt-2 text-xs text-success-text">
                  Instala el plugin, pega esta clave y publica el shortcode <code>[wppc_panel]</code> en la página del panel.
                </p>
              </div>
            ) : null}
          </>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="font-semibold">Mis claves activas</h2>
        {state.keys.length === 0 ? (
          <p className="rounded-md border border-dashed p-5 text-sm text-text-3">Todavía no has generado claves de acceso.</p>
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {state.keys.map((k) => (
              <div key={k.id} className="rounded-md border border-line bg-surface p-4">
                <p className="flex items-center gap-2 font-semibold"><Globe2 size={16} /> {k.integrationName || "Sitio"}</p>
                <p className="truncate text-sm text-text-2">{k.siteUrl}</p>
                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-3">
                  <span>Creada: {fmt(k.createdAt)}</span>
                  <span>Vence: {fmt(k.expiresAt)}</span>
                  <span>Último uso: {fmt(k.lastUsedAt)}</span>
                </div>
                <button
                  disabled={busy}
                  onClick={() => void revokeKey(k.integrationId)}
                  className="mt-3 rounded-sm border border-danger-soft px-3 py-1.5 text-sm text-danger-text"
                >Revocar clave</button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
