"use client";

import { useCallback, useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { confirmAction } from "@/components/ui/confirm";
import { Loading } from "@/components/ui/loading";
import { request } from "./global-channel-request";
import { SiteContactPanel } from "./site-contact-panel";

type Channel = {
  id: string;
  name: string;
  siteUrl: string;
  keyPrefix: string;
  status: "activo" | "pausado" | "revocado";
  lastSyncAt: string | null;
  lastOrigin: string | null;
  instances: number;
  properties: number;
};

type Instance = {
  id: string;
  name: string;
  included: boolean;
  properties: { id: string; name: string; tipo: string; included: boolean }[];
};

type Action = "pausar" | "reactivar" | "revocar" | "regenerar_contrasena";
type Secrets = { title: string; key?: string; password: string };

const STATUS = {
  activo: { label: "Activo", variant: "success" },
  pausado: { label: "Pausado", variant: "warning" },
  revocado: { label: "Revocado", variant: "destructive" },
} as const;

const API = "/api/settings/global-channel";

function syncDate(value: string | null): string {
  return value
    ? new Date(value).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" })
    : "Sin sincronizar";
}

export function GlobalChannelClient() {
  const [channels, setChannels] = useState<Channel[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [secrets, setSecrets] = useState<Secrets | null>(null);
  const [name, setName] = useState("");
  const [siteUrl, setSiteUrl] = useState("");
  const [password, setPassword] = useState("");
  const [moving, setMoving] = useState<{ id: string; siteUrl: string } | null>(null);
  const [selected, setSelected] = useState<{ id: string; view: "contacto" | "inventario" } | null>(null);

  const refetch = useCallback(async () => {
    const result = await request<{ channels: Channel[] }>(API);
    if ("error" in result) setError(result.error);
    else setChannels(result.data.channels);
  }, []);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const result = await request<{ channel: Channel; key: string; password: string }>(API, {
      method: "POST",
      body: JSON.stringify({ name, siteUrl, ...(password ? { password } : {}) }),
    });
    setBusy(false);
    if ("error" in result) return setError(result.error);
    setSecrets({ title: `Credenciales de ${name}`, key: result.data.key, password: result.data.password });
    setName("");
    setSiteUrl("");
    setPassword("");
    // Lo que sigue siempre es decir a qué WhatsApp escriben los visitantes.
    setSelected({ id: result.data.channel.id, view: "contacto" });
    void refetch();
  }

  async function run(channel: Channel, action: Action) {
    if (action === "revocar" && !(await confirmAction({ title: `¿Revocar la clave de «${channel.name}»?`, description: "Esta acción no se puede deshacer.", confirmLabel: "Revocar clave", tone: "danger" }))) return;
    if (
      action === "regenerar_contrasena" &&
      !(await confirmAction({ title: `¿Regenerar la contraseña de «${channel.name}»?`, description: "La web dejará de sincronizar hasta que la actualices.", confirmLabel: "Regenerar", tone: "danger" }))
    ) return;
    setBusy(true);
    setError("");
    const result = await request<{ password?: string }>(`${API}/${channel.id}`, {
      method: "PATCH",
      body: JSON.stringify({ action }),
    });
    setBusy(false);
    if ("error" in result) return setError(result.error);
    if (result.data.password) {
      setSecrets({ title: `Contraseña nueva de ${channel.name}`, password: result.data.password });
    }
    void refetch();
  }

  async function changeSite(event: React.FormEvent) {
    event.preventDefault();
    if (!moving) return;
    setBusy(true);
    setError("");
    const result = await request(`${API}/${moving.id}`, {
      method: "PATCH",
      body: JSON.stringify({ action: "cambiar_direccion", siteUrl: moving.siteUrl }),
    });
    setBusy(false);
    if ("error" in result) return setError(result.error);
    setMoving(null);
    void refetch();
  }

  const isOpen = (id: string, view: "contacto" | "inventario") => selected?.id === id && selected.view === view;
  const toggleView = (id: string, view: "contacto" | "inventario") => setSelected(isOpen(id, view) ? null : { id, view });
  const open = channels?.find((channel) => channel.id === selected?.id);

  return (
    <div className="max-w-5xl space-y-6" data-global-channel>
      <header>
        <h2 className="text-xl font-semibold">Monitoreo y Conexión Web (Multi-Instancia)</h2>
        <p className="text-sm text-muted-foreground">
          Conecta sitios externos para que muestren las propiedades publicadas de todas tus instancias. Sus formularios llegan a Prospectos.
        </p>
      </header>

      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

      {secrets && (
        <section role="status" className="space-y-3 rounded-lg border border-warning-soft bg-warning-tint p-4">
          <h4 className="font-semibold">{secrets.title}</h4>
          <p className="text-sm">Cópialas ahora. No se volverán a mostrar. La web no las necesita: solo abren el panel de integración del sitio.</p>
          {secrets.key && <Secret label="Clave" value={secrets.key} />}
          <Secret label="Contraseña" value={secrets.password} />
          <Button size="sm" variant="outline" onClick={() => setSecrets(null)}>Ya las guardé</Button>
        </section>
      )}

      <form onSubmit={(event) => void create(event)} className="space-y-4 rounded-lg border bg-card p-4">
        <h4 className="font-semibold">Conectar un sitio</h4>
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="channel-name">Nombre</Label>
            <Input id="channel-name" required minLength={2} maxLength={120} value={name}
              onChange={(event) => setName(event.target.value)} placeholder="Portafolio Web Principal" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="channel-url">Dirección del sitio</Label>
            <Input id="channel-url" type="url" required value={siteUrl}
              onChange={(event) => setSiteUrl(event.target.value)} placeholder="https://tu-web.com" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="channel-password">Contraseña</Label>
            <Input id="channel-password" type="password" autoComplete="new-password" minLength={10} maxLength={128}
              value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Vacía: se genera sola" />
          </div>
        </div>
        <Button type="submit" size="sm" disabled={busy}>Crear conexión</Button>
      </form>

      <section className="space-y-3">
        <h4 className="font-semibold">Sitios conectados</h4>
        {channels === null ? (
          !error && <Loading kind="form" rows={4} label="Cargando…" />
        ) : channels.length === 0 ? (
          <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
            Aún no hay sitios conectados.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-lg border bg-card">
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs text-muted-foreground">
                <tr>
                  <th className="p-3 font-medium">Sitio y origen</th>
                  <th className="p-3 font-medium">Estado</th>
                  <th className="p-3 font-medium">Última sincronización</th>
                  <th className="p-3 text-right font-medium">Instancias</th>
                  <th className="p-3 text-right font-medium">Propiedades</th>
                  <th className="p-3 font-medium">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {channels.map((channel) => (
                  <tr key={channel.id} className="border-b last:border-0" data-channel-status={channel.status}>
                    <td className="p-3">
                      <p className="font-medium">{channel.name}</p>
                      <p className="break-all text-xs text-muted-foreground">{channel.siteUrl}</p>
                      <p className="font-mono text-xs text-muted-foreground">{channel.keyPrefix}…</p>
                      {moving?.id === channel.id && (
                        <form onSubmit={(event) => void changeSite(event)} className="mt-2 min-w-56 space-y-2" data-change-site>
                          <Label htmlFor="channel-new-url">Dirección nueva del sitio</Label>
                          <Input id="channel-new-url" required inputMode="url" autoCapitalize="none" autoComplete="off" value={moving.siteUrl}
                            onChange={(event) => setMoving({ id: channel.id, siteUrl: event.target.value })} placeholder="https://tu-dominio.com" />
                          <p className="text-xs text-muted-foreground">Cámbiala cuando tu dominio ya abra la página. Se conservan las claves, el contacto y el inventario elegido.</p>
                          <div className="flex gap-2">
                            <Button type="submit" size="sm" disabled={busy}>Guardar</Button>
                            <Button type="button" size="sm" variant="outline" onClick={() => setMoving(null)}>Cancelar</Button>
                          </div>
                        </form>
                      )}
                    </td>
                    <td className="p-3">
                      <Badge variant={STATUS[channel.status].variant}>{STATUS[channel.status].label}</Badge>
                    </td>
                    <td className="p-3">{syncDate(channel.lastSyncAt)}</td>
                    <td className="p-3 text-right tabular-nums">{channel.instances}</td>
                    <td className="p-3 text-right tabular-nums">{channel.properties}</td>
                    <td className="p-3">
                      {channel.status === "revocado" ? (
                        <span className="text-xs text-muted-foreground">Sin acciones</span>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          <Button size="sm" variant="outline" disabled={busy} onClick={() => toggleView(channel.id, "contacto")}>
                            {isOpen(channel.id, "contacto") ? "Cerrar contacto" : "Contacto y redes"}
                          </Button>
                          <Button size="sm" variant="outline" disabled={busy} onClick={() => toggleView(channel.id, "inventario")}>
                            {isOpen(channel.id, "inventario") ? "Cerrar selección" : "Elegir inventario"}
                          </Button>
                          <Button size="sm" variant="outline" disabled={busy}
                            onClick={() => setMoving({ id: channel.id, siteUrl: channel.siteUrl })}>Cambiar dirección</Button>
                          <Button size="sm" variant="outline" disabled={busy}
                            onClick={() => void run(channel, channel.status === "activo" ? "pausar" : "reactivar")}>
                            {channel.status === "activo" ? "Pausar" : "Reactivar"}
                          </Button>
                          <Button size="sm" variant="outline" disabled={busy}
                            onClick={() => void run(channel, "regenerar_contrasena")}>Regenerar contraseña</Button>
                          <Button size="sm" variant="destructive" disabled={busy}
                            onClick={() => void run(channel, "revocar")}>Revocar</Button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {channels?.some((channel) => channel.status !== "revocado") && <OriginSnippet />}

      {open && open.status !== "revocado" && (selected?.view === "contacto"
        ? <SiteContactPanel key={open.id} channel={open} />
        : <SelectionPanel key={open.id} channel={open} />)}
    </div>
  );
}

/** El sitio ya manda solicitudes; con esto también dice de qué campaña llegó cada una. */
function OriginSnippet() {
  const [base, setBase] = useState("");
  useEffect(() => setBase(window.location.origin), []);
  return (
    <details className="rounded-lg border bg-card p-4" data-origin-snippet>
      <summary className="min-h-11 cursor-pointer content-center font-semibold">Saber de qué campaña llega cada prospecto</summary>
      <div className="mt-2 space-y-3 text-sm">
        <p>Pide a quien lleva tu sitio que haga estos dos cambios. Si tu sitio es WordPress, basta con actualizar el plugin.</p>
        <Secret label="1. En la página" value={`<script src="${base}/widget/origen.js" async></script>`} />
        <Secret label="2. Al enviar" value="tracking: window.ArveoOrigen?.datos()" />
        <p className="text-text-2">La campaña se recuerda mientras la pestaña sigue abierta. Para conservarla 90 días, el sitio debe llamar a <code>ArveoOrigen.permitir()</code> cuando la persona acepte las cookies.</p>
      </div>
    </details>
  );
}

function Secret({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="w-24 font-medium">{label}</span>
      <code className="min-w-0 break-all rounded bg-card px-2 py-1">{value}</code>
      <Button size="sm" variant="ghost" onClick={() => {
        void navigator.clipboard?.writeText(value).then(() => setCopied(true), () => undefined);
      }}>{copied ? "Copiada" : "Copiar"}</Button>
    </div>
  );
}

function SelectionPanel({ channel }: { channel: Channel }) {
  const [instances, setInstances] = useState<Instance[] | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const url = `${API}/${channel.id}/inventory`;

  useEffect(() => {
    let cancelled = false;
    void request<{ instances: Instance[] }>(url).then((result) => {
      if (cancelled) return;
      if ("error" in result) setError(result.error);
      else setInstances(result.data.instances);
    });
    return () => { cancelled = true; };
  }, [url]);

  async function toggle(organizationId: string, included: boolean, productId?: string) {
    setSaving(true);
    setError("");
    const result = await request<{ instances: Instance[] }>(url, {
      method: "PUT",
      body: JSON.stringify({ organizationId, included, ...(productId ? { productId } : {}) }),
    });
    setSaving(false);
    if ("error" in result) setError(result.error);
    else setInstances(result.data.instances);
  }

  return (
    <section className="space-y-3 rounded-lg border bg-card p-4" aria-label={`Selección de ${channel.name}`}>
      <div>
        <h4 className="font-semibold">Qué muestra {channel.name}</h4>
        <p className="text-sm text-muted-foreground">
          Las instancias nuevas se agregan solas. Los productos se encienden uno por uno. Los cambios llegan a la web en su próxima sincronización.
        </p>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {!instances && !error && <Loading kind="form" rows={4} label="Cargando…" />}
      {instances?.map((instance) => {
        const shown = instance.properties.filter((property) => property.included).length;
        return (
          <div key={instance.id} className="rounded-md border p-3" data-instance={instance.id}>
            <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
              <input type="checkbox" checked={instance.included} disabled={saving}
                onChange={(event) => void toggle(instance.id, event.target.checked)} />
              <span className="min-w-0 flex-1">{instance.name}</span>
              <span className="text-xs font-normal text-muted-foreground">
                {shown} de {instance.properties.length} en la web
              </span>
            </label>
            {instance.properties.length > 0 && (
              <details className="mt-2">
                <summary className="cursor-pointer text-xs text-muted-foreground">Ver inventario</summary>
                <ul className="mt-2 grid gap-1.5 pl-6 sm:grid-cols-2">
                  {instance.properties.map((property) => (
                    <li key={property.id}>
                      <label className="flex cursor-pointer items-center gap-2 text-sm">
                        <input type="checkbox" checked={property.included} disabled={saving}
                          onChange={(event) => void toggle(instance.id, event.target.checked, property.id)} />
                        <span>{property.name}{property.tipo === "producto" && " (producto)"}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        );
      })}
    </section>
  );
}
