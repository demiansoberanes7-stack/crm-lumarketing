"use client";

import { useCallback, useEffect, useState } from "react";
import { ExternalLink, List, Lock, Pause, Pencil, Play, RefreshCw, Trash2, Zap } from "lucide-react";
import { AddButton } from "@/components/ui/add-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { LoadError } from "@/components/load-error";
import { confirmAction } from "@/components/ui/confirm";
import { Loading } from "@/components/ui/loading";

type Webhook = {
  id: string;
  name: string;
  url: string;
  events: string[];
  active: boolean;
  hasSecret: boolean;
  createdAt: string;
};

type Delivery = {
  id: string;
  event: string;
  status: string;
  attempts: number;
  lastStatusCode: number | null;
  lastError: string | null;
  createdAt: string;
  deliveredAt: string | null;
};

type EventLabel = Record<string, string>;
type TestResult = { id: string; ok: boolean; text: string };

export function WebhooksClient() {
  // null = todavía no se sabe. Sin distinguirlo, un 500 se leía como «no tienes webhooks».
  const [webhooks, setWebhooks] = useState<Webhook[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [availableEvents, setAvailableEvents] = useState<string[]>([]);
  const [eventLabels, setEventLabels] = useState<EventLabel>({});
  const [showNew, setShowNew] = useState(false);
  const [editing, setEditing] = useState<Webhook | null>(null);
  const [error, setError] = useState("");
  const [openDeliveries, setOpenDeliveries] = useState<string | null>(null);
  const [testing, setTesting] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<TestResult | null>(null);
  const [deliveriesVersion, setDeliveriesVersion] = useState(0);

  const refetch = useCallback(async () => {
    const res = await fetch("/api/settings/webhooks").catch(() => null);
    if (!res?.ok) {
      setLoadFailed(true);
      return;
    }
    const data = (await res.json()) as {
      webhooks: Webhook[];
      availableEvents: string[];
      eventLabels: EventLabel;
    };
    setWebhooks(data.webhooks);
    setAvailableEvents(data.availableEvents);
    setEventLabels(data.eventLabels);
    setLoadFailed(false);
  }, []);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  async function deleteWebhook(id: string) {
    if (!(await confirmAction({ title: "¿Eliminar este webhook permanentemente?", description: "El sistema de destino dejará de recibir avisos.", confirmLabel: "Eliminar webhook", tone: "danger" }))) return;
    setError("");
    const res = await fetch(`/api/settings/webhooks/${id}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) setError("No se pudo eliminar el webhook");
    void refetch();
  }

  async function toggleActive(webhook: Webhook) {
    setError("");
    const res = await fetch(`/api/settings/webhooks/${webhook.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ active: !webhook.active }),
    }).catch(() => null);
    if (!res?.ok) setError("No se pudo cambiar el estado del webhook");
    void refetch();
  }

  /**
   * "Probar envío": dispara un `webhook.test` real y trae el veredicto en la
   * misma respuesta. Sin esto, configurar un webhook era un acto de fe.
   */
  async function testWebhook(id: string) {
    setTesting(id);
    setTestResult(null);
    const res = await fetch(`/api/settings/webhooks/${id}/test`, { method: "POST" }).catch(() => null);
    const data = (await res?.json().catch(() => null)) as {
      ok?: boolean;
      status?: number | null;
      ms?: number;
      error?: string | { message?: string } | null;
    } | null;
    setTesting(null);
    setDeliveriesVersion((v) => v + 1);
    const detail = typeof data?.error === "string" ? data.error : data?.error?.message;
    if (!res?.ok) {
      setTestResult({ id, ok: false, text: res ? detail ?? "No se pudo probar el webhook" : "No se pudo contactar al servidor" });
      return;
    }
    setTestResult(
      data?.ok
        ? { id, ok: true, text: `Entregado ✓ HTTP ${data.status} en ${data.ms} ms` }
        : { id, ok: false, text: `No se entregó: ${detail ?? "sin detalle"}` }
    );
  }

  if (loadFailed && webhooks === null) {
    return <LoadError message="No se pudo cargar la lista de webhooks." onRetry={() => void refetch()} />;
  }

  return (
    <div className="max-w-3xl space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">Webhooks de salida</h2>
          <p className="text-sm text-muted-foreground">
            Avisa a otro sistema (Make, Zapier, n8n o el tuyo) cuando pase algo en el CRM.
            Si el destino falla, se reintenta hasta 3 veces en unos 6 minutos.
          </p>
        </div>
        <AddButton disabled={webhooks === null} onClick={() => { setShowNew(true); setEditing(null); }}>Agregar webhook</AddButton>
      </header>

      {error && <p role="alert" className="text-destructive">{error}</p>}
      {loadFailed && (
        <p role="alert" className="text-sm text-destructive">
          No se pudo actualizar la lista; se muestra la última que cargó.
        </p>
      )}

      {webhooks === null ? (
        <Loading kind="form" rows={4} label="Cargando…" />
      ) : webhooks.length === 0 ? (
        <div className="rounded-lg border border-dashed p-8 text-center">
          <p className="text-sm font-medium">Sin webhooks configurados</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Los mensajes que entran por WhatsApp, Messenger e Instagram no se configuran aquí,
            sino en Conexiones. Esta pantalla es solo para avisar a otros sistemas.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {webhooks.map((wh) => (
            <div key={wh.id} className="rounded-lg border bg-card p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1 basis-60">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium">{wh.name}</span>
                    <Badge variant={wh.active ? "success" : "secondary"}>
                      {wh.active ? "Activo" : "Pausado"}
                    </Badge>
                    {wh.hasSecret && (
                      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                        <Lock className="h-3 w-3" /> Firmado
                      </span>
                    )}
                  </div>
                  <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                    <ExternalLink className="h-3 w-3 shrink-0" />
                    <span className="truncate" title={wh.url}>{wh.url}</span>
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {wh.events.map((ev) => (
                      <Badge key={ev} variant="outline" className="text-xs">
                        {ev === "*" ? "Todos los eventos" : eventLabels[ev] ?? ev}
                      </Badge>
                    ))}
                  </div>
                </div>
                <div className="flex shrink-0 gap-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    title="Probar envío" aria-label="Probar envío"
                    disabled={testing === wh.id}
                    onClick={() => void testWebhook(wh.id)}
                  >
                    <Zap className={testing === wh.id ? "h-4 w-4 animate-pulse" : "h-4 w-4"} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    title={openDeliveries === wh.id ? "Ocultar entregas" : "Ver entregas"}
                    aria-label={openDeliveries === wh.id ? "Ocultar entregas" : "Ver entregas"}
                    aria-expanded={openDeliveries === wh.id}
                    onClick={() => setOpenDeliveries((cur) => (cur === wh.id ? null : wh.id))}
                  >
                    <List className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    title={wh.active ? "Pausar" : "Activar"}
                    aria-label={wh.active ? "Pausar" : "Activar"}
                    onClick={() => void toggleActive(wh)}
                  >
                    {wh.active ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    title="Editar" aria-label="Editar"
                    onClick={() => { setEditing(wh); setShowNew(true); }}
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    title="Eliminar" aria-label="Eliminar"
                    onClick={() => void deleteWebhook(wh.id)}
                  >
                    <Trash2 className="h-4 w-4 text-destructive" />
                  </Button>
                </div>
              </div>
              {testing === wh.id && <p role="status" className="mt-3 text-sm text-muted-foreground">Enviando una prueba…</p>}
              {testResult?.id === wh.id && (
                <p role="status" className={`mt-3 break-words text-sm ${testResult.ok ? "text-success-text" : "text-destructive"}`}>
                  {testResult.text}
                </p>
              )}
              {openDeliveries === wh.id && (
                <DeliveriesPanel webhookId={wh.id} eventLabels={eventLabels} version={deliveriesVersion} />
              )}
            </div>
          ))}
        </div>
      )}

      {(showNew || editing) && (
        <WebhookForm
          availableEvents={availableEvents}
          eventLabels={eventLabels}
          existing={editing}
          onClose={() => { setShowNew(false); setEditing(null); }}
          onSaved={() => { setShowNew(false); setEditing(null); setError(""); void refetch(); }}
        />
      )}
    </div>
  );
}

/** Historial de entregas de un webhook (Éxito/Falló · evento · HTTP · intentos). */
function DeliveriesPanel({ webhookId, eventLabels, version }: { webhookId: string; eventLabels: EventLabel; version: number }) {
  const [rows, setRows] = useState<Delivery[] | null>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await fetch(`/api/settings/webhooks/${webhookId}/deliveries?limit=20`).catch(() => null);
      if (cancelled) return;
      if (!res?.ok) {
        setError("No se pudo cargar el historial");
        return;
      }
      const data = (await res.json()) as { deliveries: Delivery[] };
      setRows(data.deliveries);
      setError("");
    })();
    return () => { cancelled = true; };
  }, [webhookId, version, reload]);

  if (error) return <p className="mt-3 text-xs text-destructive">{error}</p>;
  if (!rows) return <p className="mt-3 text-xs text-muted-foreground">Cargando entregas…</p>;
  if (rows.length === 0)
    return <p className="mt-3 text-xs text-muted-foreground">Todavía no se ha entregado nada.</p>;

  return (
    <div className="mt-3 space-y-1.5 border-t pt-3">
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium">Últimas 20 entregas (se guardan 30 días)</p>
        <button type="button" onClick={() => setReload((n) => n + 1)} className="inline-flex min-h-8 items-center gap-1 text-xs text-primary hover:underline">
          <RefreshCw className="h-3 w-3" /> Actualizar
        </button>
      </div>
      {rows.map((d) => (
        <div key={d.id} className="flex flex-wrap items-center gap-2 text-xs">
          <Badge variant={d.status === "delivered" ? "success" : d.status === "failed" ? "destructive" : "secondary"}>
            {d.status === "delivered" ? "Éxito" : d.status === "failed" ? "Falló" : d.attempts > 0 ? "Se reintentará" : "Enviando"}
          </Badge>
          <span className="text-muted-foreground">{d.event === "webhook.test" ? "Prueba manual" : eventLabels[d.event] ?? d.event}</span>
          {d.lastStatusCode !== null && <span className="text-muted-foreground">HTTP {d.lastStatusCode}</span>}
          <span className="text-muted-foreground">{d.attempts} intento{d.attempts === 1 ? "" : "s"}</span>
          <time className="text-muted-foreground">
            {new Date(d.deliveredAt ?? d.createdAt).toLocaleString("es-MX")}
          </time>
          {d.lastError && (
            <details className="w-full">
              <summary className="cursor-pointer text-muted-foreground">Ver error</summary>
              <p className="break-all text-destructive">{d.lastError}</p>
            </details>
          )}
        </div>
      ))}
    </div>
  );
}

function WebhookForm({
  availableEvents,
  eventLabels,
  existing,
  onClose,
  onSaved,
}: {
  availableEvents: string[];
  eventLabels: EventLabel;
  existing: Webhook | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(existing?.name ?? "");
  const [url, setUrl] = useState(existing?.url ?? "");
  const [secret, setSecret] = useState("");
  const [clearSecret, setClearSecret] = useState(false);
  const [events, setEvents] = useState<string[]>(
    // "*" se guardó por la API: aquí se enseña como todos marcados.
    existing?.events.includes("*") ? [...availableEvents] : existing?.events ?? []
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const allSelected = availableEvents.length > 0 && availableEvents.every((ev) => events.includes(ev));
  // Un clic fuera del cuadro no debe tirar lo que ya se escribió.
  const dirty = name !== (existing?.name ?? "") || url !== (existing?.url ?? "") || secret !== "";

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !dirty) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dirty, onClose]);

  function toggleEvent(ev: string) {
    setEvents((prev) =>
      prev.includes(ev) ? prev.filter((e) => e !== ev) : [...prev, ev]
    );
  }

  function toggleAll() {
    setEvents(allSelected ? [] : [...availableEvents]);
  }

  async function handleSave() {
    if (!name.trim() || !url.trim() || events.length === 0) return;
    setSaving(true);
    setError("");

    const body: Record<string, unknown> = {
      name: name.trim(),
      url: url.trim(),
      events,
    };
    // `secret: ""` es la señal de "borrarlo": el servidor lo traduce en null.
    if (clearSecret) body.secret = "";
    else if (secret) body.secret = secret;

    const res = await fetch(
      existing ? `/api/settings/webhooks/${existing.id}` : "/api/settings/webhooks",
      {
        method: existing ? "PATCH" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }
    ).catch(() => null);

    setSaving(false);
    if (!res) {
      setError("No hay conexión con el servidor");
      return;
    }
    if (!res.ok) {
      const err = await res.json().catch(() => null);
      setError(err?.error?.message ?? "No se pudo guardar el webhook");
      return;
    }
    onSaved();
  }

  return (
    <div
      className="sheet-overlay fixed inset-0 z-50 !mt-0 flex items-center justify-center overflow-y-auto bg-overlay p-4"
      onClick={() => { if (!dirty) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={existing ? "Editar webhook" : "Agregar webhook"}
        className="sheet max-h-[85dvh] w-full max-w-lg overflow-y-auto rounded-lg border bg-card p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="sheet-head mb-4 font-semibold">
          {existing ? "Editar webhook" : "Agregar webhook"}
        </h3>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="wh-name">Nombre</Label>
            <Input
              id="wh-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Mi sistema externo"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="wh-url">URL del webhook</Label>
            <Input
              id="wh-url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://mi-sistema.com/webhook"
            />
            <p className="text-xs text-muted-foreground">
              Debe empezar con <code>https://</code> y ser accesible desde internet.
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="wh-secret">Secreto de firma (opcional)</Label>
            <Input
              id="wh-secret"
              type="password"
              value={secret}
              onChange={(e) => { setSecret(e.target.value); setClearSecret(false); }}
              autoComplete="new-password"
              placeholder={existing?.hasSecret ? "Guardado; déjalo vacío para conservarlo" : "Una clave que también pondrás en el destino"}
              disabled={clearSecret}
            />
            <p className="text-xs text-muted-foreground">
              Con él, cada aviso lleva la cabecera <code>X-Webhook-Signature</code> (HMAC-SHA256) para
              que el destino compruebe que viene de tu CRM.
            </p>
            {existing?.hasSecret && (
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={clearSecret}
                  onChange={(e) => setClearSecret(e.target.checked)}
                  className="accent-primary"
                />
                Quitar el secreto guardado
              </label>
            )}
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label>Eventos</Label>
              <button
                type="button"
                onClick={toggleAll}
                className="text-xs text-primary hover:underline"
              >
                {allSelected ? "Ninguno" : "Todos"}
              </button>
            </div>
            <div className="max-h-48 space-y-1 overflow-y-auto rounded-md border p-2">
              {availableEvents.map((ev) => (
                <label key={ev} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={events.includes(ev)}
                    onChange={() => toggleEvent(ev)}
                    className="accent-primary"
                  />
                  <span className="text-muted-foreground">{eventLabels[ev] ?? ev}</span>
                </label>
              ))}
            </div>
          </div>
        </div>
        {error && <p role="alert" className="mt-4 text-sm text-destructive">{error}</p>}
        <div className="sheet-foot mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button
            disabled={saving || !name.trim() || !url.trim() || events.length === 0}
            onClick={() => void handleSave()}
          >
            {saving ? "Guardando…" : "Guardar"}
          </Button>
        </div>
      </div>
    </div>
  );
}
