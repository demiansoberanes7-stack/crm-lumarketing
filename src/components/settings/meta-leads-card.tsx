"use client";

import Link from "next/link";
import { DataFields } from "@/components/ui/data-fields";
import { useCallback, useEffect, useState } from "react";
import { ClipboardList, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm";
import { Label } from "@/components/ui/label";
import type { MetaLeadActivity } from "@/server/meta-leads/activity";
import type { MetaLeadsConfig } from "@/server/meta-leads/settings";

type View = {
  ready: boolean;
  config: MetaLeadsConfig | null;
  status: { syncedAt: string | null; readError: string | null; sendError: string | null };
  activity: MetaLeadActivity;
};
type Option = { id: string; name: string };
type Options = { pages: Option[]; datasets: Option[] };

const URL_BASE = "/api/settings/meta-leads";
const SELECT = "h-11 w-full rounded-md border bg-background px-3 text-sm sm:h-10";
const when = (iso: string) => new Date(iso).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" });

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init).catch(() => null);
  const data = await res?.json().catch(() => null);
  if (!res?.ok || !data) throw new Error(data?.error?.message ?? "No se pudo conectar con el CRM. Inténtalo de nuevo.");
  return data as T;
}

/** Formularios de las campañas de Meta: entran a Prospectos y su avance regresa a Meta. */
export function MetaLeadsCard() {
  const [view, setView] = useState<View | null>(null);
  const [options, setOptions] = useState<Options | null>(null);
  const [pageId, setPageId] = useState("");
  const [datasetId, setDatasetId] = useState("");
  const [importDays, setImportDays] = useState("7");
  const [busy, setBusy] = useState<"options" | "save" | "sync" | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    request<View>(URL_BASE).then(
      (data) => { if (active) setView(data); },
      (cause: Error) => { if (active) setError(cause.message); }
    );
    return () => { active = false; };
  }, []);

  const run = useCallback(async (kind: "options" | "save" | "sync", task: () => Promise<void>) => {
    setBusy(kind);
    setError(null);
    try {
      await task();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(null);
    }
  }, []);

  const openOptions = () => run("options", async () => {
    const found = await request<Options>(`${URL_BASE}?options=1`);
    setOptions(found);
    setPageId(view?.config?.pageId ?? found.pages[0]?.id ?? "");
    // Ya conectado se respeta lo elegido; la primera vez se propone el primero.
    setDatasetId(view?.config ? view.config.datasetId ?? "" : found.datasets[0]?.id ?? "");
  });

  const save = () => run("save", async () => {
    const dataset = options?.datasets.find((item) => item.id === datasetId);
    setView(await request<View>(URL_BASE, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        pageId,
        pageName: options?.pages.find((page) => page.id === pageId)?.name ?? pageId,
        importDays: Number(importDays),
        datasetId: datasetId || null,
        datasetName: dataset?.name ?? null,
      }),
    }));
    setOptions(null);
  });

  const disconnect = async () => {
    const ok = await confirmAction({
      title: "¿Dejar de recibir formularios de Meta?",
      description: "Los prospectos que ya entraron se quedan. Tampoco se le reportará más avance a Meta.",
      confirmLabel: "Desconectar",
    });
    if (ok) await run("save", async () => { setView(await request<View>(URL_BASE, { method: "DELETE" })); setOptions(null); });
  };

  const config = view?.config ?? null;
  const problem = view?.status.readError ?? null;
  const newPage = pageId !== config?.pageId;

  return (
    <section aria-labelledby="meta-leads-title" className="space-y-4 rounded-xl border bg-card p-4 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="meta-leads-title" className="flex items-center gap-2 font-semibold text-info-text">
          <span className="rounded-md bg-info-tint p-1"><ClipboardList className="h-4 w-4" aria-hidden /></span>
          Formularios de Meta
        </h3>
        {config && <Badge variant={problem ? "destructive" : "success"}>{problem ? "Con problema" : "Recibiendo"}</Badge>}
      </div>
      <p className="text-sm text-text-2">
        Quien llena un formulario de tus campañas de Facebook o Instagram entra solo a Prospectos, en un par de minutos.
      </p>

      {error && <p role="alert" className="text-sm text-danger-text">{error}</p>}
      {view && !view.ready && <p className="text-sm text-text-2">Primero guarda el token y la cuenta en la tarjeta de Meta Ads, aquí arriba.</p>}

      {config && !options && (
        <>
          <dl className="grid gap-3 text-sm sm:grid-cols-3">
            <div><dt className="text-text-2">Página</dt><dd className="font-medium [overflow-wrap:anywhere]">{config.pageName}</dd></div>
            <div><dt className="text-text-2">Avance hacia Meta</dt><dd className="font-medium [overflow-wrap:anywhere]">{config.datasetId ? config.datasetName ?? config.datasetId : "Apagado"}</dd></div>
            <div><dt className="text-text-2">Última revisión</dt><dd className="font-medium">{view?.status.syncedAt ? when(view.status.syncedAt) : "En espera"}</dd></div>
          </dl>
          {problem && <p role="alert" className="text-sm text-danger-text">{problem}</p>}
          {view?.status.sendError && <p role="alert" className="text-sm text-danger-text">{view.status.sendError}</p>}
          <Activity activity={view!.activity} reporting={Boolean(config.datasetId)} />
        </>
      )}

      {options && (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="meta-leads-page">Página de Facebook</Label>
              <select id="meta-leads-page" className={SELECT} value={pageId} onChange={(event) => setPageId(event.target.value)}>
                {options.pages.length === 0 && <option value="">El token no tiene páginas asignadas</option>}
                {options.pages.map((page) => <option key={page.id} value={page.id}>{page.name}</option>)}
              </select>
            </div>
            {newPage && (
              <div>
                <Label htmlFor="meta-leads-since">Traer también los que ya llegaron</Label>
                <select id="meta-leads-since" className={SELECT} value={importDays} onChange={(event) => setImportDays(event.target.value)}>
                  <option value="0">No, solo los nuevos</option>
                  <option value="7">Los últimos 7 días</option>
                  <option value="90">Los últimos 90 días</option>
                </select>
              </div>
            )}
            <div className="sm:col-span-2">
              <Label htmlFor="meta-leads-dataset">Contarle a Meta qué prospectos avanzan</Label>
              <select id="meta-leads-dataset" className={SELECT} value={datasetId} onChange={(event) => setDatasetId(event.target.value)}>
                <option value="">No enviar nada</option>
                {options.datasets.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
              <p className="mt-1 text-xs text-text-2">
                La IA de Meta lo usa para buscar gente parecida a quien sí te compra. Se envía el número con el que Meta identifica el formulario, la etapa (nuevo, calificado o cliente) y la fecha. No se envían nombre, teléfono, correo ni montos.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void save()} disabled={busy !== null || !pageId}>{busy === "save" ? "Conectando…" : "Guardar conexión"}</Button>
            <Button variant="outline" onClick={() => setOptions(null)} disabled={busy !== null}>Cancelar</Button>
          </div>
        </div>
      )}

      {view?.ready && !options && (
        <div className="flex flex-wrap gap-2">
          <Button variant={config ? "outline" : "default"} onClick={() => void openOptions()} disabled={busy !== null}>
            {busy === "options" ? "Consultando a Meta…" : config ? "Cambiar" : "Conectar formularios"}
          </Button>
          {config && (
            <>
              <Button variant="outline" disabled={busy !== null} onClick={() => void run("sync", async () => setView(await request<View>(URL_BASE, { method: "POST" })))}>
                <RefreshCw className={`mr-2 h-4 w-4 ${busy === "sync" ? "animate-spin" : ""}`} aria-hidden /> Revisar ahora
              </Button>
              <Button variant="ghost" onClick={() => void disconnect()} disabled={busy !== null}>Desconectar</Button>
            </>
          )}
        </div>
      )}
    </section>
  );
}

const EVENT_STATUS: Record<string, { label: string; variant: "success" | "destructive" | "secondary" }> = {
  sent: { label: "enviado", variant: "success" },
  failed: { label: "no aceptado", variant: "destructive" },
  pending: { label: "por enviar", variant: "secondary" },
};

function Activity({ activity, reporting }: { activity: MetaLeadActivity; reporting: boolean }) {
  if (activity.recent.length === 0) {
    return <p className="text-sm text-text-2">Todavía no llega ningún formulario. El primero aparecerá aquí y en Prospectos.</p>;
  }
  return (
    <div className="space-y-2">
      <DataFields columns={4} items={[
        { label: "Recibidos", value: activity.received },
        activity.waiting > 0 && { label: "Por dar de alta", value: activity.waiting },
        reporting && { label: "Avances enviados a Meta", value: activity.sent },
        reporting && activity.rejected > 0 && { label: "No aceptados", value: activity.rejected, tone: "text-danger-text" },
      ]} />
      <ul className="divide-y rounded-lg border">
        {activity.recent.map((lead) => (
          <li key={lead.id} className="space-y-1 p-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-x-3">
              {lead.contactId
                ? <Link href={`/prospectos?contact=${lead.contactId}`} className="font-medium underline underline-offset-4">{lead.name}</Link>
                : <span className="font-medium">{lead.error ? "No se pudo dar de alta" : "Contacto eliminado"}</span>}
              <span className="text-xs text-text-2">{when(lead.submittedAt)}</span>
            </div>
            <p className="text-xs text-text-2 [overflow-wrap:anywhere]">
              {[lead.campaign, lead.form].filter(Boolean).join(" · ") || "Sin campaña"}{lead.isTest && " · prueba, no se reporta"}
            </p>
            {lead.error && <p className="text-xs text-danger-text">{lead.error} Se vuelve a intentar solo.</p>}
            {reporting && lead.events.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {lead.events.map((event) => {
                  const status = EVENT_STATUS[event.status] ?? EVENT_STATUS.pending!;
                  return <Badge key={event.name} variant={status.variant} title={event.error ?? undefined}>{event.name}: {status.label}</Badge>;
                })}
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
