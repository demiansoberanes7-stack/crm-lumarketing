"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { BarChart3, CalendarDays, Megaphone, Search, Send } from "lucide-react";
import { GoogleFileForm, PropertyNumberForm } from "@/components/settings/google-file-form";
import { LoadError } from "@/components/load-error";
import { request, when } from "@/components/notifications/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm";
import { GOOGLE_SERVICE_KEYS, GOOGLE_SERVICES, isResultService, type GoogleConnectionView, type GoogleResource, type GoogleService, type GoogleServiceView } from "@/lib/google-services";
import type { GoogleReport } from "@/server/google/services";
import { Loading } from "@/components/ui/loading";

const ICONS = { analytics: BarChart3, "search-console": Search, ads: Megaphone, "ads-ventas": Send, "ads-calificados": Send } as const;
type Overview = { connections: GoogleConnectionView[]; services: GoogleServiceView[] };
const selectClass = "mt-1 h-11 w-full rounded-md border bg-background px-3 text-sm";

/** Una tarjeta por servicio: conectar, elegir qué ver, consultar y quitar. */
export function GoogleServices({ ready, result }: { ready: boolean; result: { ok: boolean; text: string } | null }) {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    const response = await request<Overview>("/api/google/connections");
    if (response.ok) { setData(response.data); setError(""); } else setError(response.message);
  }, []);
  useEffect(() => { void load(); }, [load]);
  // Un `?resultado=` que se queda en la dirección volvería a anunciar lo mismo al recargar.
  useEffect(() => { if (result) window.history.replaceState({}, "", window.location.pathname); }, [result]);
  return (
    <div className="space-y-4">
      <header><h2 className="text-xl font-semibold">Google</h2><p className="text-sm text-text-2">Conecta tu cuenta y mira tus cifras aquí. El CRM no cambia nada en tus cuentas. Solo manda datos a Google en las tarjetas que lo dicen.</p></header>
      {result && <p role={result.ok ? "status" : "alert"} className={result.ok ? "rounded-md border border-success-soft bg-success-tint p-3 text-sm text-success-text" : "rounded-md border border-danger-soft bg-danger-tint p-3 text-sm text-danger-text"}>{result.text}</p>}
      {!ready && <p className="rounded-md border border-warning-soft bg-warning-tint p-3 text-sm text-warning-text">Para usar el botón «Conectar» falta registrar la aplicación de Google. Lo hace una sola vez quien opera el sistema. Google Analytics también se puede conectar con un archivo JSON.</p>}
      {error && <LoadError message={error} onRetry={() => void load()} />}
      {!data && !error && <Loading kind="form" rows={4} label="Cargando…" />}
      {data && GOOGLE_SERVICE_KEYS.map((service) => <ServiceCard key={service} service={service} ready={ready} data={data} reload={load} />)}
      <section className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-4">
        <CalendarDays className="h-5 w-5 shrink-0" aria-hidden />
        <div className="min-w-0 flex-1"><h3 className="font-semibold">Google Calendar</h3><p className="text-sm text-text-2">Citas y tareas. Se conecta aparte porque cada persona puede tener el suyo.</p></div>
        <Link href="/settings/google" className="inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-4">Abrir</Link>
      </section>
    </div>
  );
}

function ServiceCard({ service, ready, data, reload }: { service: GoogleService; ready: boolean; data: Overview; reload: () => Promise<void> }) {
  const info = GOOGLE_SERVICES[service];
  const Icon = ICONS[service];
  const link = data.services.find((item) => item.service === service);
  const connection = data.connections.find((item) => item.id === link?.connectionId);
  const file = connection?.file ?? false;
  // Un archivo JSON no puede dar permisos por el botón: no se ofrece como cuenta.
  const accounts = data.connections.filter((item) => !item.file);
  const healthy = connection?.status === "connected" && link?.permission;
  const [resources, setResources] = useState<GoogleResource[] | null>(null);
  const [account, setAccount] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function connect(connectionId?: string) {
    setBusy(true);
    const response = await request<{ url: string }>("/api/google/connect", "POST", { service, connectionId: connectionId || null });
    if (response.ok) window.location.assign(response.data.url);
    else { setBusy(false); setMessage({ ok: false, text: response.message }); }
  }
  const discover = useCallback(async () => {
    setBusy(true);
    const response = await request<{ resources: GoogleResource[] }>(`/api/google/resources?service=${service}`);
    setBusy(false);
    if (response.ok) { setResources(response.data.resources); setMessage(null); } else { setMessage({ ok: false, text: response.message }); await reload(); }
  }, [service, reload]);
  const waiting = Boolean(healthy && !link?.resourceId);
  useEffect(() => { if (waiting) void discover(); }, [waiting, discover]);
  async function choose(id: string) {
    if (!id) return;
    setBusy(true);
    const response = await request("/api/google/resources", "POST", { service, id });
    setBusy(false);
    if (response.ok) { setResources(null); setMessage(null); await reload(); } else setMessage({ ok: false, text: response.message });
  }
  async function remove() {
    if (!(await confirmAction({ title: `¿Desconectar ${info.label}?`, description: isResultService(service) ? "Google dejará de recibir estos resultados. Lo ya enviado se queda allá." : "Dejarás de ver sus cifras aquí. En Google no se borra nada.", confirmLabel: "Desconectar", tone: "danger" }))) return;
    const response = await request("/api/google/disconnect", "POST", { service });
    if (!response.ok) setMessage({ ok: false, text: response.message });
    setResources(null);
    await reload();
  }
  const groups = [...new Set((resources ?? []).map((item) => item.group ?? ""))];
  return (
    <section data-google-service={service} className="space-y-3 rounded-lg border bg-card p-4" aria-label={info.label}>
      <div className="flex items-start gap-3">
        <Icon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
        <div className="min-w-0 flex-1"><h3 className="font-semibold">{info.label}</h3><p className="text-sm text-text-2">{info.description}</p></div>
        <Badge variant={!link ? "secondary" : healthy ? (link.resourceId ? "success" : "warning") : "destructive"}>{!link ? "Sin conectar" : !healthy ? "Reconectar" : link.resourceId ? "Conectado" : "Falta elegir"}</Badge>
      </div>
      {link && connection && (
        <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
          <dt className="text-text-2">{file ? "Archivo JSON" : "Cuenta"}</dt><dd className="break-all font-medium">{connection.email}</dd>
          {link.resourceName && <><dt className="text-text-2">{info.resource}</dt><dd className="break-words font-medium">{link.resourceName}</dd></>}
          <dt className="text-text-2">Permiso</dt><dd>Solo {info.access}</dd>
          {link.lastSyncAt && <><dt className="text-text-2">Última consulta</dt><dd>{when(link.lastSyncAt)}</dd></>}
        </dl>
      )}
      {link && !healthy && <p role="alert" className="text-sm text-danger-text">{connection?.message ?? "Falta un permiso. Vuelve a conectar."}</p>}
      {message && <p role={message.ok ? "status" : "alert"} className={message.ok ? "text-sm text-success-text" : "text-sm text-danger-text"}>{message.text}</p>}
      {resources && (resources.length === 0
        ? <p className="text-sm text-text-2">Esta cuenta no tiene acceso a ningún recurso de {info.label}. {isResultService(service) ? "En Google Ads crea una conversión nueva de tipo «Importar» desde clics y vuelve aquí." : file ? "En Analytics agrega su correo como Lector, o escribe el número de la propiedad." : "Pide acceso a quien lo administra o conecta otra cuenta."}</p>
        : <label className="block text-sm font-semibold">{isResultService(service) ? "Elige a qué conversión avisar" : "Elige qué ver"}
            <select className={selectClass} defaultValue="" disabled={busy} onChange={(event) => void choose(event.target.value)}>
              <option value="" disabled>{busy ? "Comprobando…" : `${info.resource}…`}</option>
              {groups.map((group) => <optgroup key={group} label={group || info.label}>{resources.filter((item) => (item.group ?? "") === group).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</optgroup>)}
            </select>
          </label>)}
      {file && healthy && !resources?.length && (resources || message) && <PropertyNumberForm email={connection?.email ?? ""} busy={busy} onSave={choose} />}
      {!link && accounts.length > 0 && (
        <label className="block text-sm font-semibold">Con qué cuenta
          <select className={selectClass} value={account} onChange={(event) => setAccount(event.target.value)}>
            <option value="">Otra cuenta de Google</option>{accounts.map((item) => <option key={item.id} value={item.id}>{item.email}</option>)}
          </select>
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        {!link && <Button className="min-h-11" disabled={!ready || busy} onClick={() => void connect(account)}>Conectar</Button>}
        {link && !healthy && !file && <Button className="min-h-11" disabled={!ready || busy} onClick={() => void connect(link.connectionId)}>Volver a conectar</Button>}
        {healthy && link?.resourceId && !resources && <Button variant="outline" className="min-h-11" disabled={busy} onClick={() => void discover()}>Cambiar {info.resource.toLowerCase()}</Button>}
        {link && <Button variant="ghost" className="min-h-11" disabled={busy} onClick={() => void remove()}>Desconectar</Button>}
      </div>
      {service === "analytics" && (!link || (file && !healthy)) && <GoogleFileForm onConnected={async () => { setMessage(null); setResources(null); await reload(); }} />}
      {healthy && link?.resourceId && <Report key={link.resourceId} service={service} />}
    </section>
  );
}

const show = (value: number, kind: GoogleReport["totals"][number]["kind"]) => kind === "money" ? value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : kind === "number" ? value.toLocaleString("en-US") : value.toLocaleString("en-US", { maximumFractionDigits: 1 });
function Report({ service }: { service: GoogleService }) {
  const [days, setDays] = useState(28);
  const [report, setReport] = useState<GoogleReport | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    let alive = true;
    setReport(null); setError("");
    void request<{ report: GoogleReport | null }>(`/api/google/report?service=${service}&days=${days}`).then((response) => { if (!alive) return; if (response.ok) setReport(response.data.report); else setError(response.message); });
    return () => { alive = false; };
  }, [open, service, days]);
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)} className="border-t pt-2">
      <summary className="min-h-11 cursor-pointer content-center text-sm font-semibold">Ver cifras</summary>
      <label className="block max-w-xs text-sm font-semibold">Periodo<select className={selectClass} value={days} onChange={(event) => setDays(Number(event.target.value))}><option value={7}>Últimos 7 días</option><option value={28}>Últimos 28 días</option><option value={90}>Últimos 90 días</option></select></label>
      {error && <p role="alert" className="mt-3 text-sm text-danger-text">{error}</p>}
      {!report && !error && <Loading kind="form" rows={4} label="Cargando…" />}
      {report && <div className="mt-3 space-y-4">
        <p className="text-sm text-text-2">Del {report.from} al {report.to}, contra el periodo anterior.</p>
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">{report.totals.map((item) => <div key={item.label} className="rounded-lg border p-3"><dt className="text-xs text-text-2">{item.label}</dt><dd className="text-lg font-bold tabular-nums">{show(item.value, item.kind)}</dd><dd className="text-xs text-text-2">antes {show(item.before, item.kind)}</dd></div>)}</dl>
        {report.tables.map((table) => <section key={table.title}><h4 className="text-sm font-bold">{table.title}</h4>{table.rows.length === 0 ? <p className="text-sm text-text-2">Sin datos en este periodo.</p> : <ul className="divide-y">{table.rows.map((row, index) => <li key={`${row.name}-${index}`} className="flex justify-between gap-3 py-2 text-sm"><span className="min-w-0 break-words">{row.name}{row.extra && <span className="block text-xs text-text-2">{row.extra}</span>}</span><span className="shrink-0 tabular-nums">{row.value.toLocaleString("en-US")} {table.unit}</span></li>)}</ul>}</section>)}
      </div>}
    </details>
  );
}
