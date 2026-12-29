"use client";

import { useEffect, useState } from "react";
import { ClipboardList, Copy } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm";
import { DataFields } from "@/components/ui/data-fields";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { GoogleLeadsView } from "@/server/google-leads/service";

type View = GoogleLeadsView & { path: string; key?: string };

const URL_BASE = "/api/settings/google-leads";
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" }) : "Todavía no");

function CopyField({ id, label, value }: { id: string; label: string; value: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <div className="flex gap-2">
        <Input id={id} readOnly value={value} onFocus={(event) => event.target.select()} className="min-w-0 flex-1" />
        <Button variant="outline" className="min-h-11 sm:min-h-10" aria-label={`Copiar ${label.toLowerCase()}`} onClick={() => navigator.clipboard.writeText(value).then(() => setState("copied"), () => setState("failed"))}>
          <Copy className="mr-2 h-4 w-4" aria-hidden /> {state === "copied" ? "Copiado" : "Copiar"}
        </Button>
      </div>
      {state === "failed" && <p role="alert" className="mt-1 text-xs text-danger-text">No se pudo copiar. Mantén presionado el texto para copiarlo.</p>}
    </div>
  );
}

/** Formularios de los anuncios de Google: Google los entrega y entran a Prospectos. */
export function GoogleLeadsCard() {
  const [view, setView] = useState<View | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async (method: "GET" | "POST" | "DELETE") => {
    setBusy(true);
    setError(null);
    const res = await fetch(URL_BASE, { method }).catch(() => null);
    const data = await res?.json().catch(() => null);
    if (res?.ok && data) setView(data as View);
    else setError(data?.error?.message ?? "No se pudo conectar con el CRM. Inténtalo de nuevo.");
    setBusy(false);
  };
  useEffect(() => { void load("GET"); }, []);

  const change = async () => {
    if (view?.connected && !(await confirmAction({
      title: "¿Crear otra clave?",
      description: "La clave actual deja de servir. Pega la nueva en cada formulario de Google Ads o dejarán de llegar.",
      confirmLabel: "Crear otra clave",
    }))) return;
    await load("POST");
  };
  const disconnect = async () => {
    if (await confirmAction({ title: "¿Dejar de recibir formularios de Google?", description: "Los prospectos que ya entraron se quedan.", confirmLabel: "Desconectar" })) await load("DELETE");
  };

  return (
    <section aria-labelledby="google-leads-title" className="space-y-4 rounded-xl border bg-card p-4 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="google-leads-title" className="flex items-center gap-2 font-semibold text-info-text">
          <span className="rounded-md bg-info-tint p-1"><ClipboardList className="h-4 w-4" aria-hidden /></span>
          Formularios de Google Ads
        </h3>
        {view?.connected && <Badge variant={view.received || view.testedAt ? "success" : "secondary"}>{view.received ? "Recibiendo" : view.testedAt ? "Probado" : "Falta probar"}</Badge>}
      </div>
      <p className="text-sm text-text-2">Quien llena un formulario de tus anuncios de Google entra solo a Prospectos, con sus respuestas y su asesor.</p>
      {error && <p role="alert" className="text-sm text-danger-text">{error} {!view && <button type="button" className="min-h-11 font-semibold underline" onClick={() => void load("GET")}>Reintentar</button>}</p>}

      {view?.connected && (
        <>
          <CopyField id="google-leads-url" label="URL del webhook" value={`${window.location.origin}${view.path}`} />
          {view.key
            ? <><CopyField id="google-leads-key" label="Clave" value={view.key} /><p className="text-sm text-text-2">Cópiala ahora: por seguridad no se vuelve a mostrar.</p></>
            : null}
          <ol className="list-decimal space-y-1 pl-5 text-sm text-text-2">
            <li>En Google Ads abre tu formulario de clientes potenciales y busca la integración con webhook.</li>
            <li>Pega la URL y la clave.</li>
            <li>Toca «Enviar datos de prueba» y vuelve aquí: la prueba debe tener fecha.</li>
          </ol>
          <DataFields columns={4} items={[
            { label: "Clave", value: `Termina en ${view.last4}` },
            { label: "Prueba de Google", value: when(view.testedAt) },
            { label: "Recibidos", value: view.received.toLocaleString("es-MX") },
            { label: "Último", value: when(view.lastAt) },
          ]} />
        </>
      )}
      {view && (
        <div className="flex flex-wrap gap-2">
          <Button variant={view.connected ? "outline" : "default"} disabled={busy} onClick={() => void change()}>{view.connected ? "Crear otra clave" : "Conectar formularios de Google"}</Button>
          {view.connected && <Button variant="outline" disabled={busy} onClick={() => void load("GET")}>Revisar ahora</Button>}
          {view.connected && <Button variant="ghost" disabled={busy} onClick={() => void disconnect()}>Desconectar</Button>}
        </div>
      )}
    </section>
  );
}
