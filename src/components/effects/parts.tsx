"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronsRight, Flame } from "lucide-react";
import { cn } from "@/lib/utils";
import { clamp, slidesEnough } from "./math";
import { reducedMotion, useEffectsOn } from "./context";

/**
 * Gota que corre detrás de la pestaña elegida. Va como primer hijo del
 * `tablist`; el borde que se adelanta llega antes que el otro y por eso se estira.
 */
export function TabGlider() {
  const on = useEffectsOn();
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const drop = ref.current;
    const list = drop?.parentElement;
    if (!on || !drop || !list) return;
    list.dataset.glide = "";
    let last = -1;
    const place = () => {
      const tab = list.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
      if (!tab) { drop.style.opacity = "0"; return; }
      const left = tab.offsetLeft;
      drop.dataset.toward = left >= last ? "right" : "left";
      drop.style.opacity = "1";
      drop.style.left = `${left}px`;
      // Medido desde la izquierda del contenido: la lista puede desplazarse de lado.
      drop.style.right = `calc(100% - ${left + tab.offsetWidth}px)`;
      drop.style.top = `${tab.offsetTop + 4}px`;
      drop.style.height = `${tab.offsetHeight - 8}px`;
      last = left;
    };
    place();
    const frame = requestAnimationFrame(() => { drop.dataset.ready = ""; });
    const changes = new MutationObserver(place);
    changes.observe(list, { attributes: true, subtree: true, attributeFilter: ["aria-selected"] });
    const size = new ResizeObserver(place);
    size.observe(list);
    return () => { cancelAnimationFrame(frame); changes.disconnect(); size.disconnect(); delete list.dataset.glide; };
  }, [on]);
  return on ? <span ref={ref} aria-hidden data-fx="tab-glider" className="fx-glider" /> : null;
}

/** Tres puntos mientras la IA escribe. El texto queda para el lector de pantalla. */
export function TypingBubble({ label }: { label: string }) {
  const on = useEffectsOn();
  if (!on) return <p className="text-sm text-text-3">{label}</p>;
  return (
    <div role="status" data-fx="typing" className="flex w-fit items-center gap-1 rounded-2xl rounded-bl-md bg-muted px-4 py-3">
      <span className="sr-only">{label}</span>
      {[0, 1, 2].map((dot) => <span key={dot} aria-hidden className="fx-dot" style={{ animationDelay: `${dot * 0.16}s` }} />)}
    </div>
  );
}

/** Nivel como una batería: cuerpo, borne y carga. */
export function BatteryLevel({ percent, low }: { percent: number; low: boolean }) {
  const on = useEffectsOn();
  const width = `${clamp(percent, 0, 100)}%`;
  if (!on) {
    return (
      <span aria-hidden className="mt-2 block h-1.5 overflow-hidden rounded-full bg-subtle">
        <span className={`block h-full rounded-full ${low ? "bg-danger" : "bg-success"}`} style={{ width }} />
      </span>
    );
  }
  return (
    <span aria-hidden data-fx="battery" className="mt-2 flex items-center gap-0.5">
      <span className="block h-4 flex-1 overflow-hidden rounded-[6px] border border-border-strong p-0.5">
        <span className={cn("fx-charge block h-full rounded-[3px]", low ? "bg-danger" : "bg-success")} style={{ width }} />
      </span>
      <span className="h-2 w-[3px] rounded-r-sm bg-border-strong" />
    </span>
  );
}

/** Aro que se vacía junto a «Deshacer». Con el puntero encima se detiene; con movimiento reducido no hay límite. */
export function UndoRing({ seconds = 10, onEnd }: { seconds?: number; onEnd: () => void }) {
  const on = useEffectsOn();
  const [show, setShow] = useState(false);
  useEffect(() => { setShow(on && !reducedMotion()); }, [on]);
  if (!show) return null;
  return (
    <svg aria-hidden data-fx="undo" viewBox="0 0 20 20" className="h-5 w-5 shrink-0 -rotate-90">
      <circle cx="10" cy="10" r="8" fill="none" strokeWidth="2.5" className="stroke-border" />
      <circle cx="10" cy="10" r="8" fill="none" strokeWidth="2.5" strokeLinecap="round" pathLength={100} strokeDasharray="100"
        className="fx-undo stroke-brand" style={{ animationDuration: `${seconds}s` }} onAnimationEnd={onEnd} />
    </svg>
  );
}

/** Racha: solo con días de verdad. Menos de dos no es racha. */
export function StreakFlame({ days }: { days: number }) {
  const on = useEffectsOn();
  if (!on || days < 2) return null;
  return (
    <p data-fx="streak" className="mb-4 inline-flex items-center gap-2 rounded-full border bg-card px-3.5 py-1.5 text-sm shadow-xs">
      <Flame aria-hidden className="fx-flame h-5 w-5 text-warning-text" strokeWidth={2} />
      <span><strong className="tabular-nums">{days}</strong> días seguidos terminando tareas</span>
    </p>
  );
}

/** Barras con el volumen real del micrófono. Si el navegador no deja medirlo, no se dibujan. */
export function VoiceBars({ stream }: { stream: MediaStream | null }) {
  const on = useEffectsOn();
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!on || !stream || !box.current) return;
    const bars = [...box.current.children] as HTMLElement[];
    let context: AudioContext | null = null;
    let timer: ReturnType<typeof setInterval> | undefined;
    try {
      context = new AudioContext();
      const meter = context.createAnalyser();
      meter.fftSize = 256;
      context.createMediaStreamSource(stream).connect(meter);
      const samples = new Uint8Array(meter.fftSize);
      const levels = bars.map(() => 0);
      timer = setInterval(() => {
        meter.getByteTimeDomainData(samples);
        const peak = samples.reduce((top, value) => Math.max(top, Math.abs(value - 128)), 0) / 128;
        levels.push(peak);
        levels.shift();
        bars.forEach((bar, index) => { bar.style.transform = `scaleY(${clamp((levels.at(index) ?? 0) * 1.8, 0.12, 1)})`; });
      }, 90);
    } catch {
      // Sin medidor la grabación sigue igual.
    }
    return () => { clearInterval(timer); void context?.close().catch(() => undefined); };
  }, [on, stream]);
  if (!on || !stream) return null;
  return (
    <span ref={box} aria-hidden data-fx="voice" className="flex h-6 min-w-0 flex-1 items-center gap-[3px] overflow-hidden">
      {Array.from({ length: 24 }, (_, index) => <span key={index} className="fx-bar" />)}
    </span>
  );
}

const QUICK_EMOJI = ["👍", "🙌", "😊", "🏠", "📍", "✅", "🙏", "❤️"];

/** Emojis que saltan uno tras otro; el elegido se escribe en el mensaje. No se envía nada. */
export function EmojiRow({ onPick }: { onPick: (emoji: string) => void }) {
  return (
    <div role="group" aria-label="Agregar un emoji al mensaje" data-fx="emoji" className="flex flex-wrap items-center">
      {QUICK_EMOJI.map((emoji, index) => (
        <button key={emoji} type="button" aria-label={`Agregar ${emoji}`} onClick={() => onPick(emoji)}
          className="fx-emoji grid h-11 w-9 place-items-center rounded-full text-2xl leading-none" style={{ animationDelay: `${index * 0.03}s` }}>{emoji}</button>
      ))}
    </div>
  );
}

/**
 * Confirmar arrastrando: evita borrar de un toque sin querer. Con el teclado o
 * un lector de pantalla no se puede arrastrar; por eso un toque lo cambia por
 * el botón de siempre.
 */
export function SlideToConfirm({ label, onConfirm, fallback }: { label: string; onConfirm: () => void; fallback: ReactNode }) {
  const [simple, setSimple] = useState(false);
  const [x, setX] = useState(0);
  const [moving, setMoving] = useState(false);
  const track = useRef<HTMLDivElement>(null);
  const start = useRef<number | null>(null);
  const moved = useRef(false);
  const room = () => (track.current ? track.current.clientWidth - 52 : 0);
  if (simple) return <>{fallback}</>;
  return (
    <div ref={track} data-fx="slide" data-no-swipe className="relative h-[52px] w-full touch-none select-none overflow-hidden rounded-full border bg-danger-tint">
      <span aria-hidden className="absolute inset-y-0 left-0 rounded-full bg-danger" style={{ width: x + 52, opacity: x ? 1 : 0 }} />
      <span aria-hidden className="absolute inset-0 grid place-items-center pl-12 pr-4 text-center text-sm font-semibold text-danger-text" style={{ opacity: 1 - Math.min(1, x / 90) }}>Desliza para confirmar</span>
      <button
        type="button"
        aria-label={`${label}. Desliza a la derecha, o toca para usar un botón`}
        className={cn("absolute left-1 top-1 grid h-[42px] w-11 place-items-center rounded-full bg-card text-danger-text shadow-md", !moving && "transition-transform duration-200")}
        style={{ transform: `translateX(${x}px)` }}
        onPointerDown={(event) => { start.current = event.clientX; moved.current = false; setMoving(true); event.currentTarget.setPointerCapture(event.pointerId); }}
        onPointerMove={(event) => {
          if (start.current === null) return;
          const next = clamp(event.clientX - start.current, 0, room());
          if (next > 4) moved.current = true;
          setX(next);
        }}
        onPointerUp={() => {
          const done = slidesEnough(x, room());
          start.current = null; setMoving(false);
          if (done) { navigator.vibrate?.(12); onConfirm(); } else setX(0);
        }}
        onPointerCancel={() => { start.current = null; setMoving(false); setX(0); }}
        onClick={() => { if (!moved.current) setSimple(true); }}
      >
        <ChevronsRight className="h-5 w-5" aria-hidden />
      </button>
    </div>
  );
}
