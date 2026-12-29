"use client";

import { useEffect } from "react";
import { rememberTracking } from "@/lib/landing-tracking";
import type { LandingHit } from "@/lib/landing-metrics";

/** Sin moverse este rato, ya no se está leyendo. */
const IDLE_MS = 45_000;

/** Cuenta la visita, el tiempo con la página a la vista y los toques a WhatsApp. No guarda quién es. */
export function LandingTracker({ slug, advisor, product }: { slug: string; advisor: string | null; product?: string }) {
  useEffect(() => {
    rememberTracking(slug);
    const url = `/api/public/inventario/${encodeURIComponent(slug)}/visita`;
    const send = (hit: LandingHit) => {
      const body = JSON.stringify({ ...hit, ...(advisor ? { advisor } : {}) });
      if (!navigator.sendBeacon?.(url, body)) void fetch(url, { method: "POST", body, keepalive: true }).catch(() => undefined);
    };
    let first = false;
    try {
      const key = `visita:${slug}`;
      const today = new Date().toDateString();
      first = localStorage.getItem(key) !== today;
      if (first) localStorage.setItem(key, today);
    } catch { /* navegación privada */ }
    send({ kind: "vista", first, ...(product ? { product } : {}) });

    let seconds = 0;
    let active = Date.now();
    const move = () => { active = Date.now(); };
    const timer = product ? setInterval(() => { if (document.visibilityState === "visible" && Date.now() - active < IDLE_MS && seconds < 1800) seconds += 1; }, 1000) : undefined;
    const flush = () => { if (product && seconds > 0) { send({ kind: "lectura", product, seconds }); seconds = 0; } };
    const hidden = () => { if (document.visibilityState === "hidden") flush(); };
    const click = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.("a[data-whatsapp]");
      if (link) send({ kind: "whatsapp", product: link.getAttribute("data-whatsapp") || undefined });
    };
    const signals = ["scroll", "touchstart", "pointermove", "keydown"] as const;
    for (const name of signals) window.addEventListener(name, move, { passive: true, capture: true });
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("pagehide", flush);
    document.addEventListener("click", click, true);
    return () => {
      clearInterval(timer);
      flush();
      for (const name of signals) window.removeEventListener(name, move, { capture: true });
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("click", click, true);
    };
  }, [slug, advisor, product]);
  return null;
}
