"use client";

import { useEffect, useState } from "react";
import styles from "./inventory.module.css";

type Gtag = (...args: unknown[]) => void;
type Win = Window & { dataLayer?: unknown[]; gtag?: Gtag };

/** Evento para Google Analytics. Sin permiso de la visita no hay `gtag` y no sale nada. */
export function trackLanding(event: string, params: Record<string, string>): void {
  (window as Win).gtag?.("event", event, params);
}

function load(id: string): void {
  const win = window as Win;
  if (win.gtag) return;
  const layer = (win.dataLayer ??= []);
  // Google lee `arguments`, no un arreglo: con una lista normal ignora la orden.
  win.gtag = function gtag() { layer.push(arguments); } as Gtag; // eslint-disable-line prefer-rest-params
  win.gtag("consent", "default", { analytics_storage: "granted", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" });
  win.gtag("js", new Date());
  win.gtag("config", id, { allow_google_signals: false, allow_ad_personalization_signals: false });
  const script = document.createElement("script");
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`;
  document.head.append(script);
}

/** Pregunta una vez y solo mide a quien acepta. Rechazar cuesta lo mismo que aceptar. */
export function LandingAnalytics({ id, slug, product }: { id: string; slug: string; product?: string }) {
  const [ask, setAsk] = useState(false);
  const [allowed, setAllowed] = useState(false);
  const key = `medicion:${slug}`;
  useEffect(() => {
    let saved: string | null = null;
    try { saved = localStorage.getItem(key); } catch { /* navegación privada */ }
    if (saved === "si") setAllowed(true);
    else if (saved !== "no") setAsk(true);
  }, [key]);
  useEffect(() => {
    if (!allowed) return;
    load(id);
    if (product) trackLanding("view_item", { item_id: product });
    const click = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.("a[data-whatsapp]");
      if (link) trackLanding("clic_whatsapp", { item_id: link.getAttribute("data-whatsapp") ?? "" });
    };
    document.addEventListener("click", click, true);
    return () => document.removeEventListener("click", click, true);
  }, [allowed, id, product]);
  if (!ask) return null;
  const answer = (yes: boolean) => {
    try { localStorage.setItem(key, yes ? "si" : "no"); } catch { /* se vuelve a preguntar */ }
    setAsk(false);
    setAllowed(yes);
  };
  return (
    <section className={styles.cookies} aria-label="Medición de visitas">
      <p>¿Nos permites usar Google Analytics para contar las visitas? No incluye tu nombre ni tu teléfono.</p>
      <div>
        <button type="button" onClick={() => answer(false)}>No, gracias</button>
        <button type="button" onClick={() => answer(true)}>Aceptar</button>
      </div>
    </section>
  );
}
