"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { keepAlive } from "@/lib/push-client";

/** Abre lo que se tocó en el celular y mantiene vivo el registro de este aparato. No pide permisos. */
export function PushBridge() {
  const router = useRouter();
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const onMessage = (event: MessageEvent<{ type?: string; url?: string }>) => {
      if (event.data?.type !== "open" || !event.data.url) return;
      const url = new URL(event.data.url);
      if (url.origin === window.location.origin) router.push(url.pathname + url.search);
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    // Los mensajes esperan hasta que alguien escucha.
    navigator.serviceWorker.startMessages();
    void keepAlive().catch(() => undefined);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, [router]);
  return null;
}
