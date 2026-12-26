"use client";
import { useTapAway } from "@/lib/use-tap-away";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { diagnosticCodeLine, diagnosticOutcome } from "@/lib/diagnostics-display";
import { confirmAction } from "@/components/ui/confirm";

type Event = { id: string; source: string; severity: string; code: string; message: string; metadata: Record<string, unknown>; resolved_at: string | null; created_at: string | null };
type Data = { events: Event[]; nextCursor: string | null; status: { database: string; provider: string; zernio: string; meta: string; waha: string; instagram: string; messenger: string; tiktok: string; emailAccounts: number } };
const labels: Record<string, string> = { connected: "Credenciales guardadas", reconnect_required: "Requiere reconexión", not_configured: "Sin configurar", disabled: "Desactivado en el servidor" };

const STATUS_TONE: Record<string, "success" | "warning" | "secondary"> = { connected: "success", reconnect_required: "warning" };

/** Qué significa cada código, en una frase, y qué puede hacer la persona. */
const EXPLAIN: Record<string, { what: string; fix: string }> = {
  api_failed: { what: "Una acción del sistema no se pudo completar.", fix: "Vuelve a intentar la acción. Si se repite, revisa la integración del módulo donde ocurrió." },
  connection_failed: { what: "No se pudo conectar con el proveedor externo.", fix: "Revisa credenciales, permisos y que el servicio del proveedor esté disponible." },
  connection_saved: { what: "La conexión se guardó y se verificó correctamente.", fix: "No requiere acción." },
  provider_activated: { what: "El proveedor de WhatsApp quedó activo.", fix: "No requiere acción." },
  disconnected: { what: "La conexión con el canal se desconectó.", fix: "Vuelve a conectar el canal desde su configuración." },
  webhook_failed: { what: "Un webhook falló: el CRM no pudo procesar un aviso recibido o entregar uno a tu sistema externo.", fix: "Si tiene una URL en los detalles, revísala en Ajustes → Webhooks. Si es de un canal, revisa su conexión." },
  webhook_received: { what: "Aviso del proveedor recibido y procesado.", fix: "No requiere acción." },
  subscription_failed: { what: "Las credenciales se guardaron, pero Meta no confirmó la suscripción.", fix: "Entra a WhatsApp Cloud API y repara la suscripción; luego guarda de nuevo." },
  session_changed: { what: "Cambió el estado de la sesión de WhatsApp (WAHA).", fix: "Si quedó desconectada, escanea el código QR desde WAHA." },
  session_action: { what: "Se ejecutó una acción sobre la sesión de WAHA.", fix: "No requiere acción." },
  send_failed: { what: "El mensaje no se pudo enviar.", fix: "Revisa la conexión del canal y el detalle del mensaje en la conversación." },
  media_failed: { what: "No se pudo descargar el archivo adjunto.", fix: "Revisa la conexión y que el archivo siga disponible en el proveedor." },
  ai_failed: { what: "El proveedor de IA no pudo completar su respuesta.", fix: "Revisa token, modelo y disponibilidad del servicio de IA." },
  tasks_sync_failed: { what: "La tarea se guardó, pero no se agendó en Google Calendar.", fix: "Se reintenta al editar la tarea; revisa la conexión de Calendar." },
  email_sync_failed: { what: "No se pudo sincronizar la cuenta de correo.", fix: "Revisa los datos IMAP y el estado del servidor de correo." },
};

const SEVERITY: Record<string, { label: string; cls: string }> = {
  error: { label: "Error", cls: "border-danger-soft bg-danger-tint text-danger-text" },
  warning: { label: "Advertencia", cls: "border-warning-soft bg-warning-tint text-warning-text" },
  info: { label: "Información", cls: "border-border bg-subtle text-text-2" },
};

function operationContext(event: Event): { module: string; action: string } {
  const operation = typeof event.metadata?.operation === "string" ? event.metadata.operation : "";
  const [method = "", pathname = ""] = operation.split(" ", 2);
  const technical = JSON.stringify(event.metadata?.errorDetails ?? "");
  if (!pathname && technical.includes("project_task")) {
    return { module: "Proyectos", action: "Cargar las tareas del proyecto" };
  }
  const normalized = pathname.replace(/\/[^/]+$/, "/:id");
  const moduleName = pathname.startsWith("/api/projects") ? "Proyectos"
    : pathname.startsWith("/api/calendar") ? "Calendario"
      : pathname.startsWith("/api/quotes") ? "Cotizaciones"
        : pathname.startsWith("/api/contacts") ? "Contactos"
          : pathname.startsWith("/api/inbox") || pathname.startsWith("/api/conversations") ? "Bandeja de entrada"
            : pathname.startsWith("/api/settings") ? "Configuración"
              : pathname.startsWith("/api/agenda") || pathname.startsWith("/api/bookings") ? "Agenda"
                : event.source === "api" ? "API del sistema" : event.source;

  if (pathname.includes("/tasks")) return { module: moduleName, action: method === "GET" ? "Cargar tareas del proyecto" : "Gestionar tarea del proyecto" };
  if (pathname.includes("/report")) return { module: moduleName, action: "Cargar el reporte del proyecto" };
  if (pathname.includes("/steps")) return { module: moduleName, action: method === "GET" ? "Cargar etapas del proyecto" : "Actualizar etapa del proyecto" };
  if (pathname.includes("/projects/") && method === "GET") return { module: moduleName, action: "Abrir el expediente del proyecto" };
  if (pathname.includes("/quotes") && method === "GET") return { module: moduleName, action: "Cargar cotizaciones" };
  if (method === "GET") return { module: moduleName, action: `Consultar ${normalized || "el módulo"}` };
  if (method === "POST") return { module: moduleName, action: `Crear o ejecutar ${normalized || "una acción"}` };
  if (method === "PATCH" || method === "PUT") return { module: moduleName, action: `Actualizar ${normalized || "el módulo"}` };
  if (method === "DELETE") return { module: moduleName, action: `Eliminar ${normalized || "un registro"}` };
  return { module: moduleName, action: "Ejecutar una acción del módulo" };
}

function when(iso: string | null): { text: string; title: string } {
  if (!iso) return { text: "—", title: "" };
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return { text: "—", title: "" };
  return {
    text: date.toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" }),
    title: date.toISOString(),
  };
}

export function DiagnosticsClient() {
  const [data, setData] = useState<Data | null>(null);
  const [source, setSource] = useState("");
  const [severity, setSeverity] = useState("");
  useTapAway(source !== "" || severity !== "", () => { setSource(""); setSeverity(""); });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async (before?: string) => {
    setBusy(true); setError("");
    try {
      const params = new URLSearchParams();
      if (source) params.set("source", source);
      if (severity) params.set("severity", severity);
      if (before) params.set("before", before);
      const res = await fetch(`/api/settings/diagnostics?${params}`);
      if (!res.ok) throw new Error("No se pudo cargar Diagnóstico. Verifica tu sesión y el estado del servidor.");
      const next = await res.json() as Data;
      setData((old) => before && old ? { ...next, events: [...old.events, ...next.events] } : next);
    } catch (e) { setError(e instanceof Error ? e.message : "Error de conexión"); }
    finally { setBusy(false); }
  }, [source, severity]);
  useEffect(() => { void load(); }, [load]);
  async function resolve(event: Event) {
    const res = await fetch("/api/settings/diagnostics", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: event.id, resolved: !event.resolved_at }) }).catch(() => null);
    if (!res?.ok) { setError("No se pudo actualizar el evento"); return; }
    // Se marca en su sitio: recargar perdía las páginas ya abiertas.
    const at = event.resolved_at ? null : new Date().toISOString();
    setData((old) => old ? { ...old, events: old.events.map((e) => e.id === event.id ? { ...e, resolved_at: at } : e) } : old);
  }
  async function resolveAll() {
    if (!(await confirmAction({ title: "¿Marcar como resueltos todos los eventos pendientes que coinciden con estos filtros?", description: "Si el problema sigue, aparecerá uno nuevo.", confirmLabel: "Marcar resueltos" }))) return;
    setBusy(true); setError("");
    const res = await fetch("/api/settings/diagnostics", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...(source ? { source } : {}), ...(severity ? { severity } : {}) }) }).catch(() => null);
    setBusy(false);
    if (!res?.ok) { setError("No se pudieron marcar los eventos."); return; }
    await load();
  }
  return <div className="max-w-5xl space-y-6">
    <header><h2 className="text-xl font-semibold">Diagnóstico y errores</h2><p className="text-sm text-text-2">Eventos operativos de los últimos 30 días. Acceso exclusivo del propietario.</p></header>
    {data && <section className="grid gap-3 sm:grid-cols-3" aria-label="Estado del sistema">
      <div className="rounded-xl border bg-card p-4 text-sm shadow-xs"><strong>Base de datos</strong><p className="mt-1"><Badge variant={data.status.database === "Disponible" ? "success" : "warning"}>{data.status.database}</Badge></p></div>
      {([ ["zernio", "WhatsApp · Zernio", "/settings/whatsapp"], ["waha", "WAHA", "/settings/waha"], ["instagram", "Instagram", "/settings/instagram"], ["messenger", "Messenger", "/settings/messenger"], ["tiktok", "TikTok", "/settings/tiktok"] ] as const).map(([key, label, href]) => <Link key={key} href={href} className="rounded-xl border bg-card p-4 text-sm shadow-xs"><strong>{label}</strong><p className="mt-1"><Badge variant={STATUS_TONE[data.status[key]] ?? "secondary"}>{labels[data.status[key]] ?? data.status[key]}</Badge></p>{data.status.provider === key && <span className="text-xs">Proveedor activo</span>}</Link>)}
      <Link href="/settings/email" className="rounded-xl border bg-card p-4 text-sm shadow-xs"><strong>Buzón</strong><p className="mt-1 text-text-2">{data.status.emailAccounts === 1 ? "1 cuenta configurada" : `${data.status.emailAccounts} cuentas configuradas`}</p></Link>
    </section>}
    <p className="text-sm text-text-2">Los estados de credenciales no equivalen a una prueba en vivo. Abre cada integración para probarla. Los errores de arranque o de una base inaccesible se consultan en los registros (logs) de tu hosting.</p>
    <div className="flex flex-wrap gap-3">
      <label className="text-[13px] font-medium">Origen <select className="ml-1 h-9 rounded-md border border-input bg-background px-2 text-sm" value={source} onChange={(e) => setSource(e.target.value)}><option value="">Todos</option>{["api", "meta", "waha", "instagram", "messenger", "tiktok", "email", "ai", "media", "webhook"].map((s) => <option key={s}>{s}</option>)}</select></label>
      <label className="text-[13px] font-medium">Nivel <select className="ml-1 h-9 rounded-md border border-input bg-background px-2 text-sm" value={severity} onChange={(e) => setSeverity(e.target.value)}><option value="">Todos</option><option value="error">Error</option><option value="warning">Advertencia</option><option value="info">Información</option></select></label>
      <Button size="sm" variant="outline" disabled={busy} onClick={() => void load()}>{busy ? "Cargando…" : "Actualizar"}</Button>
      {data?.events.some((e) => !e.resolved_at) && <Button size="sm" variant="outline" disabled={busy} onClick={() => void resolveAll()}>Marcar todos como resueltos</Button>}
    </div>
    {error && <p role="alert" className="text-danger-text">{error}</p>}
    <section className="space-y-3" aria-label="Eventos recientes">
      {data?.events.length === 0 && <EmptyState title="Sin eventos" description="No hay nada registrado con estos filtros en los últimos 30 días." />}
      {data?.events.map((event) => {
        const explain = EXPLAIN[event.code];
        const badge = SEVERITY[event.severity] ?? { label: event.severity, cls: "border-border bg-subtle text-text-2" };
        const stamp = when(event.created_at);
        const context = operationContext(event);
        const outcome = diagnosticOutcome(event.severity);
        const technicalCode = typeof event.metadata?.errorCode === "string" ? event.metadata.errorCode : null;
        const isSchemaError = technicalCode === "42703" && typeof event.metadata?.errorDetails === "object"
          && JSON.stringify(event.metadata.errorDetails).includes("does not exist");
        return <article key={event.id} className="rounded-lg border bg-card p-4 shadow-xs">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${badge.cls}`}>{badge.label}</span>
               <strong className="text-sm">{context.module}</strong>
              {event.resolved_at && <span className="rounded-full border border-success-soft bg-success-tint px-2 py-0.5 text-[11px] font-medium text-success-text">Resuelto</span>}
            </div>
            <time className="text-xs text-text-3" dateTime={event.created_at ?? undefined} title={stamp.title}>{stamp.text}</time>
          </div>
           <p className="mt-2 text-sm text-text-2"><span className="font-medium">Acción: </span>{context.action}</p>
            <p className={`mt-1 text-sm font-medium ${outcome.className}`}>Resultado: {outcome.label}</p>
            <p className="mt-2 text-sm text-text-2">{isSchemaError ? "La base de datos no tiene todavía una columna que necesita este módulo." : explain?.what ?? event.message}</p>
            <p className="mt-1 text-sm text-text-2"><span className="font-medium text-text-2">Qué hacer: </span>{isSchemaError ? "Reinicia o redepliega la aplicación para ejecutar la reparación automática del esquema." : explain?.fix ?? "Revisa el módulo y vuelve a intentar la acción."}</p>
           <p className="mt-2 text-[11px] text-text-3">{diagnosticCodeLine(event.code, event.source, event.metadata ?? {})}</p>
          <details className="mt-2">
            <summary className="cursor-pointer text-xs text-text-2">Detalles técnicos (credenciales y tokens ocultos)</summary>
            <pre className="mt-2 max-h-[24rem] overflow-auto whitespace-pre-wrap break-words rounded bg-muted/40 p-3 text-[11px]">{JSON.stringify(event.metadata, null, 2)}</pre>
          </details>
          <Button size="sm" variant="outline" onClick={() => void resolve(event)}>{event.resolved_at ? "Resuelto · Reabrir" : "Marcar resuelto"}</Button>
        </article>;
      })}
    </section>
    {data?.nextCursor && <Button size="sm" variant="outline" disabled={busy} onClick={() => void load(data.nextCursor!)}>Ver anteriores</Button>}
  </div>;
}
