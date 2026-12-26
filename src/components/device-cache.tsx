"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm";
import {
  askDevice,
  discardPendingWrite,
  pendingWrites,
  sendPendingWrite,
  type DeviceMessage,
  type PendingWrite,
} from "@/lib/device-cache";

/** Antes de esto la caída no se anuncia: la persona sigue con lo que ya tenía. */
export const QUIET_MS = 15 * 60_000;
const CHECK_MS = 15_000;
/** Margen para que terminen las listas que la primera visita pidió antes de tener copia. */
const FIRST_READS_MS = 5_000;

const clock = (time: number) => new Date(time).toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" });

/** Lo que esta pantalla ya leyó antes de que la copia empezara a funcionar. */
function readsSoFar(): string[] {
  const urls = performance
    .getEntriesByType("resource")
    .filter((entry) => (entry as PerformanceResourceTiming).initiatorType === "fetch")
    .map((entry) => new URL(entry.name))
    .filter((url) => url.origin === window.location.origin && url.pathname.startsWith("/api/"))
    .map((url) => url.pathname + url.search);
  return [...new Set(urls)].slice(0, 30);
}

/**
 * Enciende la copia en el dispositivo y enseña lo poco que hay que decir de ella:
 * que algo no se guardó, lo que quedó por enviar y, si la caída se alarga, desde
 * cuándo se ven datos guardados. Las reglas viven en `public/sw.js`.
 */
export function DeviceCache({ enabled, owner }: { enabled: boolean; owner: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const [downSince, setDownSince] = useState<number | null>(null);
  const [long, setLong] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState<PendingWrite[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [outdated, setOutdated] = useState(false);
  const downRef = useRef<number | null>(null);
  const sawCopyRef = useRef(false);

  const applyState = useCallback((since: number | null) => {
    const recovered = downRef.current !== null && since === null;
    downRef.current = since;
    setDownSince(since);
    if (!recovered) return;
    setNotice(null);
    setFailed(false);
    if (sawCopyRef.current) setOutdated(true);
    router.refresh();
  }, [router]);

  const loadPending = useCallback(async () => {
    const items = await pendingWrites();
    setPending(items);
    if (items.length === 0) setOpen(false);
  }, []);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    if (!enabled) {
      void navigator.serviceWorker.getRegistration("/").then(async (registration) => {
        if (!registration?.active?.scriptURL.endsWith("/sw.js")) return;
        await askDevice({ type: "wipe" });
        // Quitar el proceso apagaría también los avisos al celular: queda solo para ellos.
        if (await registration.pushManager?.getSubscription().catch(() => null)) await navigator.serviceWorker.register("/sw.js?solo-avisos", { updateViaCache: "none" });
        else await registration.unregister();
      });
      return;
    }
    const onMessage = (event: MessageEvent<DeviceMessage>) => {
      const message = event.data;
      if (message.type === "state") applyState(message.downSince);
      if (message.type === "pending") void loadPending();
      if (message.type === "copy") {
        sawCopyRef.current = true;
        if (message.missingLastSave) {
          setNotice("Lo último que guardaste sí quedó guardado. Se verá en las listas cuando el CRM vuelva a responder.");
        }
      }
      if (message.type === "write-failed") {
        setFailed(true);
        setNotice(message.kept
          ? "No se guardó: el CRM no responde. Lo que escribiste quedó en este dispositivo para que lo envíes cuando vuelva."
          : message.doubtful
            ? "El CRM dejó de responder y no sabemos si el cambio se hizo. Revísalo cuando vuelva, antes de repetirlo."
            : "El cambio no se hizo: el CRM no responde. Inténtalo de nuevo en unos minutos.");
      }
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    const firstVisit = navigator.serviceWorker.controller === null;
    let late: ReturnType<typeof setTimeout> | undefined;
    void navigator.serviceWorker
      .register("/sw.js", { updateViaCache: "none" })
      .then(() => navigator.serviceWorker.ready)
      .then(() => askDevice<{ downSince: number | null }>({
        type: "hello", owner, url: window.location.pathname + window.location.search, reads: readsSoFar(),
      }))
      .then((state) => {
        if (!state) return;
        // Abierta durante la caída: esta pantalla ya es una copia.
        if (state.downSince !== null) sawCopyRef.current = true;
        applyState(state.downSince);
        void loadPending();
        if (firstVisit) late = setTimeout(() => void askDevice({ type: "reads", reads: readsSoFar() }, 1), FIRST_READS_MS);
      })
      .catch(() => undefined); // Navegación privada o sin espacio: el CRM funciona igual, sin copia.
    return () => {
      clearTimeout(late);
      navigator.serviceWorker.removeEventListener("message", onMessage);
    };
  }, [enabled, owner, applyState, loadPending]);

  // Al cambiar de pantalla sin recargar, se guarda también su versión completa.
  useEffect(() => {
    if (!enabled) return;
    // La dirección de llegada, que es la del menú: algunas pantallas le agregan
    // filtros enseguida y así no se encontraría la copia al volver a entrar.
    const url = window.location.pathname + window.location.search;
    const timer = setTimeout(() => {
      void askDevice({ type: "page", url }, 1);
    }, 2_000);
    return () => clearTimeout(timer);
  }, [enabled, pathname]);

  useEffect(() => {
    if (downSince === null) {
      setLong(false);
      return;
    }
    const left = downSince + QUIET_MS - Date.now();
    setLong(left <= 0);
    const quiet = left > 0 ? setTimeout(() => setLong(true), left) : undefined;
    // Con algo de azar, para que todos los equipos no pregunten a la vez.
    const check = setInterval(() => {
      void askDevice<{ downSince: number | null }>({ type: "check" }).then((state) => state && applyState(state.downSince));
    }, CHECK_MS + Math.random() * 5_000);
    return () => {
      clearTimeout(quiet);
      clearInterval(check);
    };
  }, [downSince, applyState]);

  async function send(id: string) {
    setBusy(id);
    const result = await sendPendingWrite(id);
    setBusy(null);
    await loadPending();
    if (result?.ok) {
      setNotice(null);
      setFailed(false);
      setOutdated(true);
    }
  }

  async function discard(item: PendingWrite) {
    const accepted = await confirmAction({
      title: "¿Descartar este cambio?",
      description: "No se guardará y no se puede recuperar.",
      confirmLabel: "Descartar cambio",
      tone: "danger",
    });
    if (!accepted) return;
    await discardPendingWrite(item.id);
    await loadPending();
  }

  const banner = long && downSince !== null
    ? `Desde las ${clock(downSince)} el CRM no responde. Ves lo que ya estaba guardado en este dispositivo.`
    : null;
  if (!banner && !notice && pending.length === 0 && !outdated) return null;

  return (
    <section aria-label="Estado de la conexión" data-device-cache className="shrink-0 border-b text-sm">
      {banner && <p role="status" className="bg-warning-tint px-3 py-2 text-warning-text">{banner}</p>}
      {notice && (
        <div role={failed ? "alert" : "status"} className="flex items-center gap-2 bg-warning-tint px-3 py-1 text-warning-text">
          <p className="min-w-0 flex-1 py-1">{notice}</p>
          <Button variant="ghost" size="sm" className="min-h-11" onClick={() => setNotice(null)}>Entendido</Button>
        </div>
      )}
      {outdated && downSince === null && (
        <div role="status" className="flex items-center gap-2 px-3 py-1 text-text-2">
          <p className="min-w-0 flex-1 py-1">Hay información más reciente.</p>
          <Button variant="outline" size="sm" className="min-h-11" onClick={() => window.location.reload()}>Actualizar</Button>
        </div>
      )}
      {pending.length > 0 && (
        <div>
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((current) => !current)}
            className="flex min-h-11 w-full items-center gap-2 px-3 text-left font-semibold hover:bg-accent"
          >
            <span className="min-w-0 flex-1">Sin guardar: {pending.length}</span>
            <span className="font-normal underline">{open ? "Ocultar" : "Ver"}</span>
          </button>
          {open && (
            <ul className="max-h-[40dvh] divide-y overflow-y-auto border-t">
              {pending.map((item) => (
                <li key={item.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                  <div className="min-w-0 flex-1 basis-60">
                    <p className="break-words"><span className="font-semibold">{item.label}</span> · {clock(item.at)}</p>
                    {item.summary && <p className="break-words text-text-2">{item.summary}</p>}
                    {item.doubtful && (
                      <p className="text-warning-text">El CRM se cayó a medio guardar. Revisa que no esté ya antes de enviarlo.</p>
                    )}
                    {item.error && <p className="text-danger-text">{item.error}</p>}
                  </div>
                  <Button size="sm" className="min-h-11" disabled={downSince !== null || busy !== null} onClick={() => void send(item.id)}>
                    {busy === item.id ? "Enviando…" : "Enviar ahora"}
                  </Button>
                  <Button variant="ghost" size="sm" className="min-h-11" disabled={busy !== null} onClick={() => void discard(item)}>
                    Descartar
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
