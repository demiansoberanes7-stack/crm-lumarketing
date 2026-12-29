"use client";

import { useRef, useState } from "react";
import { FileUp } from "lucide-react";
import { request } from "@/components/notifications/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

/** Conectar Analytics con el JSON de una cuenta de servicio: se elige el archivo o se pega su contenido. */
export function GoogleFileForm({ onConnected }: { onConnected: () => Promise<void> }) {
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function send(json: string) {
    setBusy(true); setError("");
    const response = await request("/api/google/service-account", "POST", { json });
    setBusy(false);
    if (!response.ok) { setError(response.message); return; }
    setText("");
    await onConnected();
  }
  async function pick(file: File | undefined) {
    if (!file) return;
    const json = await file.text().catch(() => null);
    if (json === null) setError("No se pudo abrir el archivo. Elígelo otra vez.");
    else await send(json);
  }
  return (
    <details className="border-t pt-2">
      <summary className="min-h-11 cursor-pointer content-center text-sm font-semibold">Usar un archivo JSON</summary>
      <div className="space-y-3 pb-1">
        <p className="text-sm text-text-2">Es la clave de la cuenta de servicio, la que descargas de Google Cloud. En Analytics, su correo debe estar como Lector.</p>
        <input ref={input} type="file" accept=".json,application/json" className="hidden" aria-label="Archivo JSON de Google" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; void pick(file); }} />
        <Button variant="outline" className="min-h-11" disabled={busy} onClick={() => input.current?.click()}><FileUp className="h-4 w-4" aria-hidden />{busy ? "Comprobando con Google…" : "Elegir archivo"}</Button>
        <div className="space-y-1.5">
          <Label htmlFor="google-file-text">O pega su contenido</Label>
          <Textarea id="google-file-text" rows={4} className="font-mono text-xs" autoComplete="off" spellCheck={false} value={text} placeholder={'{"type": "service_account", …}'} onChange={(event) => setText(event.target.value)} />
        </div>
        {text.trim() && <Button className="min-h-11" disabled={busy} onClick={() => void send(text)}>{busy ? "Comprobando con Google…" : "Conectar con este JSON"}</Button>}
        {error && <p role="alert" className="text-sm text-danger-text">{error}</p>}
        <p className="text-xs text-text-3">Se guarda cifrado y no se vuelve a mostrar.</p>
      </div>
    </details>
  );
}

/** El proyecto va dentro del correo: cuenta@proyecto.iam.gserviceaccount.com. */
const enableUrl = (api: string, email: string) => {
  const project = /@([a-z0-9-]+)\.iam\.gserviceaccount\.com$/.exec(email)?.[1];
  return `https://console.cloud.google.com/apis/library/${api}.googleapis.com${project ? `?project=${project}` : ""}`;
};

/** Cuando Google no da la lista de propiedades, el número alcanza. */
export function PropertyNumberForm({ email, busy, onSave }: { email: string; busy: boolean; onSave: (id: string) => Promise<void> }) {
  const [id, setId] = useState("");
  const wrong = id !== "" && !/^\d{4,20}$/.test(id);
  return (
    <div className="space-y-1.5">
      <Label htmlFor="google-property-number">Número de la propiedad</Label>
      <div className="flex gap-2">
        <Input id="google-property-number" inputMode="numeric" className="h-11" value={id} placeholder="123456789" onChange={(event) => setId(event.target.value.trim())} />
        <Button className="min-h-11" disabled={busy || !id || wrong} onClick={() => void onSave(id)}>{busy ? "Comprobando…" : "Guardar"}</Button>
      </div>
      <p className={wrong ? "text-xs text-danger-text" : "text-xs text-text-2"}>Son solo números, no el que empieza con «G-». Está en Analytics → Administrar → Detalles de la propiedad.</p>
      <p className="text-xs text-text-2">
        Si no aparece la lista, revisa que estén activadas{" "}
        <a className="underline" target="_blank" rel="noreferrer" href={enableUrl("analyticsdata", email)}>Analytics Data</a> y{" "}
        <a className="underline" target="_blank" rel="noreferrer" href={enableUrl("analyticsadmin", email)}>Analytics Admin</a> en Google Cloud.
      </p>
    </div>
  );
}
