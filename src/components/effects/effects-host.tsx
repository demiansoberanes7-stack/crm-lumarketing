"use client";

import "./effects.css";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, Bell, Check, RotateCw } from "lucide-react";
import { MODULE_HOME } from "@/components/app-nav";
import { cn } from "@/lib/utils";
import { bubbleTilt, cardTilt, pullDistance, PULL_AT, thumbCenter } from "./math";
import { onIsland, onToast, type IslandNotice, type Toast } from "./signals";
import { reducedMotion } from "./context";

const TOAST_MS = 3_500;
const ISLAND_MS = 5_000;
const HOLD_MS = 480;
/** Pantallas donde se captura sin ventana: recargar perdería lo escrito. */
const NO_PULL = /^\/(?:settings|agent|automations|hojas|volantes|broadcasts|lab)(?:\/|$)/;
const BUSY = 'input, textarea, select, canvas, video, [contenteditable="true"], [role="dialog"], [data-no-swipe], .touch-none, .leaflet-container';

/** Monta los efectos que valen para toda la aplicación. */
export function EffectsHost() {
  useEffect(() => {
    document.documentElement.dataset.effects = "on";
    return () => { delete document.documentElement.dataset.effects; };
  }, []);
  return <><Toasts /><Island /><RangeBubble /><Gestures /><PullToRefresh /></>;
}

function Toasts() {
  const [items, setItems] = useState<Toast[]>([]);
  useEffect(() => {
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const stop = onToast((item) => {
      setItems((current) => [...current, item].slice(-4));
      const timer = setTimeout(() => { timers.delete(timer); setItems((current) => current.filter((other) => other.id !== item.id)); }, TOAST_MS);
      timers.add(timer);
    });
    return () => { stop(); timers.forEach(clearTimeout); };
  }, []);
  return (
    // Solo informa y deja pasar los toques: nunca tapa un botón.
    <ol role="status" aria-live="polite" data-fx="toasts" className="pointer-events-none fixed inset-x-0 bottom-[calc(1.25rem+env(safe-area-inset-bottom))] z-[95] grid justify-center px-4">
      {items.map((item, index) => {
        const back = items.length - 1 - index;
        return (
          <li key={item.id} className="fx-toast col-start-1 row-start-1 flex items-center gap-2 self-end rounded-full border bg-popover px-4 py-2.5 text-sm font-medium text-foreground shadow-pop"
            style={{ translate: `0 ${back * -10}px`, scale: String(1 - back * 0.05), opacity: back > 2 ? 0 : 1, zIndex: index }}>
            <Check className="h-4 w-4 shrink-0 text-success-text" strokeWidth={2.4} aria-hidden /> <span className="truncate">{item.text}</span>
          </li>
        );
      })}
    </ol>
  );
}

function Island() {
  const router = useRouter();
  const [notice, setNotice] = useState<(IslandNotice & { key: number }) | null>(null);
  useEffect(() => onIsland((next) => setNotice({ ...next, key: Date.now() })), []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), ISLAND_MS);
    return () => clearTimeout(timer);
  }, [notice]);
  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 top-[calc(0.5rem+env(safe-area-inset-top))] z-[60] flex justify-center px-16">
      {notice && (
        <button key={notice.key} type="button" data-fx="island" onClick={() => { setNotice(null); router.push(notice.href ?? "/notificaciones"); }}
          className="fx-island pointer-events-auto flex min-h-11 max-w-md items-center gap-2.5 overflow-hidden rounded-full bg-foreground py-1.5 pl-2 pr-4 text-left text-background shadow-pop">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand text-brand-fg"><Bell className="fx-ring h-4 w-4" aria-hidden /></span>
          <span className="min-w-0 truncate text-sm font-semibold">{notice.title}</span>
        </button>
      )}
    </div>
  );
}

/** Burbuja con el valor sobre cualquier barra deslizable; se inclina según la velocidad. */
function RangeBubble() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const bubble = ref.current;
    if (!bubble) return;
    let input: HTMLInputElement | null = null;
    let last = { x: 0, at: 0 };
    let settle: ReturnType<typeof setTimeout> | undefined;
    const draw = (first: boolean) => {
      if (!input) return;
      const box = input.getBoundingClientRect();
      const x = box.left + thumbCenter(Number(input.value), Number(input.min || 0), Number(input.max || 100), box.width);
      const now = performance.now();
      const speed = first ? 0 : (x - last.x) / Math.max(8, now - last.at);
      last = { x, at: now };
      bubble.textContent = input.value;
      bubble.style.left = `${x}px`;
      bubble.style.top = `${box.top + box.height / 2 - 16}px`;
      bubble.style.setProperty("--tilt", `${reducedMotion() ? 0 : bubbleTilt(speed)}deg`);
      clearTimeout(settle);
      settle = setTimeout(() => bubble.style.setProperty("--tilt", "0deg"), 90);
    };
    const down = (event: PointerEvent) => {
      if (!(event.target instanceof HTMLInputElement) || event.target.type !== "range" || event.target.disabled) return;
      input = event.target;
      requestAnimationFrame(() => { draw(true); bubble.dataset.on = ""; });
    };
    const move = (event: Event) => { if (event.target === input) draw(false); };
    const up = () => { input = null; delete bubble.dataset.on; };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("input", move, true);
    document.addEventListener("pointerup", up, true);
    document.addEventListener("pointercancel", up, true);
    return () => {
      clearTimeout(settle);
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("input", move, true);
      document.removeEventListener("pointerup", up, true);
      document.removeEventListener("pointercancel", up, true);
    };
  }, []);
  return <div ref={ref} aria-hidden data-fx="range" className="fx-bubble" />;
}

/** Tarjetas que se inclinan con el ratón y menú al mantener presionado con el dedo. */
function Gestures() {
  useEffect(() => {
    let card: HTMLElement | null = null;
    const flat = () => { card?.style.removeProperty("--rx"); card?.style.removeProperty("--ry"); card = null; };
    const tilt = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || reducedMotion()) return;
      const over = (event.target as Element | null)?.closest?.<HTMLElement>("[data-tilt]") ?? null;
      if (over !== card) flat();
      if (!over) return;
      card = over;
      const box = over.getBoundingClientRect();
      const { rx, ry } = cardTilt((event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height);
      over.style.setProperty("--rx", `${rx}deg`);
      over.style.setProperty("--ry", `${ry}deg`);
    };

    let hold: ReturnType<typeof setTimeout> | undefined;
    let from = { x: 0, y: 0 };
    let opened = false;
    const cancel = () => clearTimeout(hold);
    const press = (event: PointerEvent) => {
      opened = false;
      if (event.pointerType === "mouse" || !event.isPrimary) return;
      const target = event.target as Element;
      const row = target.closest("[data-hold-menu]");
      const button = row?.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]:not(:disabled)');
      if (!button || target.closest("button, a, input") || button.getAttribute("aria-expanded") === "true") return;
      from = { x: event.clientX, y: event.clientY };
      hold = setTimeout(() => { opened = true; navigator.vibrate?.(10); button.click(); }, HOLD_MS);
    };
    const drift = (event: PointerEvent) => { if (Math.hypot(event.clientX - from.x, event.clientY - from.y) > 10) cancel(); };
    // Al levantar el dedo, el mismo toque no debe abrir además la ficha.
    const swallow = (event: MouseEvent) => {
      if (!opened || !event.isTrusted) return;
      opened = false;
      if ((event.target as Element).closest('[role="menu"]')) return;
      event.preventDefault(); event.stopPropagation();
    };
    const context = (event: Event) => { if (opened) event.preventDefault(); };
    document.addEventListener("pointermove", tilt, { passive: true });
    document.addEventListener("pointerdown", press);
    document.addEventListener("pointermove", drift, { passive: true });
    for (const name of ["pointerup", "pointercancel"] as const) document.addEventListener(name, cancel);
    document.addEventListener("scroll", cancel, true);
    document.addEventListener("click", swallow, true);
    document.addEventListener("contextmenu", context);
    return () => {
      cancel(); flat();
      document.removeEventListener("pointermove", tilt);
      document.removeEventListener("pointerdown", press);
      document.removeEventListener("pointermove", drift);
      for (const name of ["pointerup", "pointercancel"] as const) document.removeEventListener(name, cancel);
      document.removeEventListener("scroll", cancel, true);
      document.removeEventListener("click", swallow, true);
      document.removeEventListener("contextmenu", context);
    };
  }, []);
  return null;
}

/** Con el CRM instalado en el teléfono no hay botón de recargar: se jala hacia abajo. */
function PullToRefresh() {
  const router = useRouter();
  const [pull, setPull] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const installed = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    const main = document.querySelector<HTMLElement>(".app-shell main");
    // En el navegador ese gesto ya existe.
    if (!installed || !main) return;
    let from: { x: number; y: number } | null = null;
    let distance = 0;
    const begin = (event: TouchEvent) => {
      from = null; distance = 0;
      const target = event.target as Element;
      if (event.touches.length !== 1 || NO_PULL.test(window.location.pathname) || target.closest(BUSY)) return;
      if (document.querySelector('[aria-modal="true"], [data-filling]')) return;
      if ([...main.querySelectorAll("textarea")].some((field) => field.value.trim())) return;
      for (let node: Element | null = target; node; node = node === main ? null : node.parentElement) if (node.scrollTop > 0) return;
      from = { x: event.touches[0]!.clientX, y: event.touches[0]!.clientY };
    };
    const move = (event: TouchEvent) => {
      if (!from) return;
      const dy = event.touches[0]!.clientY - from.y;
      if (!distance && (dy < 0 || Math.abs(event.touches[0]!.clientX - from.x) > dy)) { if (Math.abs(dy) > 8 || dy < 0) from = null; return; }
      distance = pullDistance(dy);
      setPull(distance);
    };
    const end = () => {
      if (from && distance >= PULL_AT) {
        setBusy(true);
        navigator.vibrate?.(10);
        router.refresh();
        window.dispatchEvent(new Event(MODULE_HOME));
        setTimeout(() => setBusy(false), 900);
      }
      from = null; distance = 0; setPull(0);
    };
    main.addEventListener("touchstart", begin, { passive: true });
    main.addEventListener("touchmove", move, { passive: true });
    main.addEventListener("touchend", end);
    main.addEventListener("touchcancel", end);
    return () => {
      main.removeEventListener("touchstart", begin);
      main.removeEventListener("touchmove", move);
      main.removeEventListener("touchend", end);
      main.removeEventListener("touchcancel", end);
    };
  }, [router]);
  if (!pull && !busy) return null;
  const ready = pull >= PULL_AT;
  const Icon = busy ? RotateCw : ArrowDown;
  return (
    <div role="status" data-fx="pull" className="pointer-events-none fixed inset-x-0 top-[calc(3.5rem+env(safe-area-inset-top))] z-40 flex justify-center" style={{ transform: `translateY(${busy ? 24 : pull * 0.5}px)` }}>
      <span className="grid h-10 w-10 place-items-center rounded-full border bg-popover text-brand-text shadow-pop">
        <Icon aria-hidden className={cn("h-5 w-5 transition-transform", busy && "animate-spin", ready && "rotate-180")} />
        <span className="sr-only">{busy ? "Actualizando" : ready ? "Suelta para actualizar" : "Jala para actualizar"}</span>
      </span>
    </div>
  );
}
