"use client";

import { useCallback, useEffect, useState } from "react";
import { Laptop, Share, Smartphone, SquarePlus } from "lucide-react";
import { LoadError } from "@/components/load-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm";
import type { PushDevice } from "@/lib/notifications/push";
import { activatePush, browserLimit, currentSubscription, forgetThisDevice, isInstalled, type PushState } from "@/lib/push-client";
import { request, when } from "./api";

const STATES: Record<PushState, { title: string; text: string }> = {
  cargando: { title: "Revisando este dispositivo…", text: "" },
  "sin-configurar": { title: "Avisos sin activar", text: "Actívalos para enterarte aunque el CRM esté cerrado." },
  "no-compatible": { title: "Navegador no compatible", text: "Este navegador no puede recibir avisos. Prueba con Chrome, Edge, Firefox o Safari actualizados." },
  "sin-https": { title: "Conexión no segura", text: "Los avisos solo funcionan entrando al CRM con https." },
  instalar: { title: "Falta un paso en tu iPhone", text: "Apple solo permite avisos si el CRM está en tu pantalla de inicio." },
  negado: { title: "Permiso denegado", text: "Este dispositivo tiene bloqueados los avisos del CRM. Actívalos en los ajustes del teléfono o del navegador, en Notificaciones, y vuelve aquí." },
  vencida: { title: "Avisos vencidos", text: "Este dispositivo dejó de recibir. Vuelve a activarlo." },
  activa: { title: "Avisos activos en este dispositivo", text: "Llegan aunque el CRM esté cerrado." },
  error: { title: "No se pudo revisar", text: "No hubo conexión con el CRM." },
};

type InstallPrompt = Event & { prompt: () => Promise<void> };

export function MyDevices() {
  const [data, setData] = useState<{ publicKey: string; devices: PushDevice[] } | null>(null);
  const [here, setHere] = useState<string | null>(null);
  const [state, setState] = useState<PushState>("cargando");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [install, setInstall] = useState<InstallPrompt | null>(null);

  const load = useCallback(async () => {
    const result = await request<{ publicKey: string; devices: PushDevice[] }>("/api/notifications/push");
    if (!result.ok) { setState("error"); setMessage({ ok: false, text: result.message }); return; }
    const subscription = await currentSubscription().catch(() => null);
    const mine = subscription ? await request<{ here: string | null }>("/api/notifications/push/here", "POST", { endpoint: subscription.endpoint }) : null;
    const id = mine?.ok ? mine.data.here : null;
    const device = result.data.devices.find((item) => item.id === id);
    setData(result.data);
    setHere(id);
    // Solo se dice «activa» si lo confirman el navegador y el servidor.
    setState(browserLimit() ?? (!device || Notification.permission !== "granted" ? "sin-configurar" : device.status === "vencida" ? "vencida" : "activa"));
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const onPrompt = (event: Event) => { event.preventDefault(); setInstall(event as InstallPrompt); };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  async function run(work: () => Promise<{ ok: boolean; text: string } | null>) {
    setBusy(true);
    setMessage(null);
    const result = await work();
    await load();
    setMessage(result);
    setBusy(false);
  }
  const activate = () => run(async () => {
    const result = await activatePush(data!.publicKey);
    return result.ok ? { ok: true, text: "Listo. Envía una prueba para comprobar que suena." } : { ok: false, text: result.message };
  });
  const test = (id: string) => run(async () => {
    const result = await request("/api/notifications/push/test", "POST", { id });
    return result.ok ? { ok: true, text: "Prueba enviada. Debe aparecer en unos segundos; si no, revisa que el teléfono no esté en silencio o en No molestar." } : { ok: false, text: result.message };
  });
  const remove = async (device: PushDevice) => {
    if (!(await confirmAction({ title: "¿Quitar este dispositivo?", description: `${device.system} · ${device.browser} dejará de recibir avisos.`, confirmLabel: "Quitar" }))) return;
    await run(async () => {
      if (device.id === here) await forgetThisDevice();
      else {
        const result = await request(`/api/notifications/push/${device.id}`, "DELETE");
        if (!result.ok) return { ok: false, text: result.message };
      }
      return { ok: true, text: "Dispositivo quitado." };
    });
  };

  if (state === "error" && !data) return <LoadError message={message?.text ?? STATES.error.text} onRetry={() => void load()} />;
  const info = STATES[state];
  const canActivate = state === "sin-configurar" || state === "vencida";
  return (
    <div className="space-y-5" data-push-state={state}>
      <section className="space-y-3 rounded-lg border bg-card p-4" aria-labelledby="este-dispositivo">
        <div>
          <h2 id="este-dispositivo" className="font-semibold">{info.title}</h2>
          {info.text && <p className="text-sm text-text-2">{info.text}</p>}
        </div>
        {state === "instalar" && (
          <ol className="space-y-2 text-sm">
            <li className="flex items-center gap-2"><Share className="h-5 w-5 shrink-0" aria-hidden /> 1. En Safari, toca el botón Compartir.</li>
            <li className="flex items-center gap-2"><SquarePlus className="h-5 w-5 shrink-0" aria-hidden /> 2. Elige «Agregar a inicio» y confirma.</li>
            <li className="flex items-center gap-2"><Smartphone className="h-5 w-5 shrink-0" aria-hidden /> 3. Abre Arveo desde el icono nuevo y vuelve a esta pantalla.</li>
          </ol>
        )}
        {canActivate && <Button size="lg" className="min-h-11 w-full sm:w-auto" disabled={busy || !data} onClick={() => void activate()}>{busy ? "Activando…" : "Activar notificaciones"}</Button>}
        {state === "activa" && here && <Button size="lg" variant="outline" className="min-h-11" disabled={busy} onClick={() => void test(here)}>Enviar una prueba</Button>}
        {install && !isInstalled() && <Button size="lg" variant="outline" className="min-h-11" onClick={() => void install.prompt().then(() => setInstall(null))}>Instalar Arveo en este dispositivo</Button>}
        {message && <p role={message.ok ? "status" : "alert"} className={message.ok ? "text-sm text-success-text" : "text-sm text-destructive"}>{message.text}</p>}
      </section>

      {data && data.devices.length > 0 && (
        <section aria-label="Mis dispositivos">
          <h2 className="mb-2 font-semibold">Mis dispositivos</h2>
          <ul className="divide-y rounded-lg border bg-card">{data.devices.map((device) => (
            <li key={device.id} className="flex flex-wrap items-center gap-3 p-3" data-push-device={device.status}>
              {device.kind === "movil" ? <Smartphone className="h-5 w-5 shrink-0" aria-hidden /> : <Laptop className="h-5 w-5 shrink-0" aria-hidden />}
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-semibold">{device.system} · {device.browser}{device.id === here && " (este)"}</p>
                <p className="text-text-2">{device.lastAcceptedAt ? `Último aviso ${when(device.lastAcceptedAt)}` : `Registrado ${when(device.createdAt)}`}{device.lastError && ` · ${device.lastError}`}</p>
              </div>
              {device.status === "vencida" && <Badge variant="secondary">Vencido</Badge>}
              <Button variant="ghost" size="sm" className="min-h-11" disabled={busy} onClick={() => void remove(device)}>Quitar</Button>
            </li>
          ))}</ul>
        </section>
      )}
      <p className="text-sm text-text-2">En la pantalla del teléfono solo se lee qué pasó. Los nombres y montos se ven al abrir el CRM.</p>
    </div>
  );
}
