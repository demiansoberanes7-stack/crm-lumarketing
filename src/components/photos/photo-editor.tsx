"use client";

import { useEffect, useRef, useState } from "react";
import { Eraser, RotateCcw, Undo2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fitSide } from "@/lib/photo-edit";
import { erase, loadEraser, newCanvas } from "@/lib/photo-eraser";

const MASK_SIDE = 1024;
const HISTORY = 4;

/** Se pinta con el dedo lo que sobra y se quita. Todo pasa en este aparato. */
export function PhotoEditor({ photo, name, onClose }: { photo: HTMLCanvasElement; name: string; /** `true` si la foto cambió. */ onClose: (changed: boolean) => void }) {
  const view = useRef<HTMLCanvasElement>(null);
  const mask = useRef<HTMLCanvasElement | null>(null);
  const last = useRef<{ x: number; y: number } | null>(null);
  const history = useRef<HTMLCanvasElement[]>([]);
  const [undo, setUndo] = useState(0);
  const [changed, setChanged] = useState(false);
  const [marked, setMarked] = useState(false);
  const [brush, setBrush] = useState(5);
  const [state, setState] = useState<"lista" | "trabajando">("lista");
  const [error, setError] = useState("");
  const size = fitSide(photo.width, photo.height, MASK_SIDE);

  const paint = () => {
    const canvas = view.current;
    if (!canvas) return;
    const context = canvas.getContext("2d")!;
    context.globalAlpha = 1;
    context.drawImage(photo, 0, 0, canvas.width, canvas.height);
    if (mask.current) { context.globalAlpha = 0.5; context.drawImage(mask.current, 0, 0); context.globalAlpha = 1; }
  };
  useEffect(() => {
    mask.current = newCanvas(size.width, size.height)[0];
    paint();
    // Se adelanta la descarga del modelo mientras la persona pinta.
    void loadEraser().catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- la foto no cambia mientras el editor está abierto
  }, []);

  const point = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return { x: ((event.clientX - box.left) / box.width) * size.width, y: ((event.clientY - box.top) / box.height) * size.height };
  };
  function stroke(event: React.PointerEvent<HTMLCanvasElement>, start: boolean) {
    if (state !== "lista" || (!start && !last.current)) return;
    if (start) event.currentTarget.setPointerCapture(event.pointerId);
    const to = point(event), from = last.current ?? to;
    const context = mask.current!.getContext("2d")!;
    context.strokeStyle = "#e11d48";
    context.lineCap = context.lineJoin = "round";
    context.lineWidth = (Math.max(size.width, size.height) * brush) / 100;
    context.beginPath();
    context.moveTo(from.x, from.y);
    context.lineTo(to.x + 0.01, to.y);
    context.stroke();
    last.current = to;
    if (!marked) setMarked(true);
    paint();
  }
  const wipe = () => { mask.current!.getContext("2d")!.clearRect(0, 0, size.width, size.height); setMarked(false); paint(); };
  const copyOf = (canvas: HTMLCanvasElement) => { const [copy, context] = newCanvas(canvas.width, canvas.height); context.drawImage(canvas, 0, 0); return copy; };

  async function remove() {
    setState("trabajando");
    setError("");
    const before = copyOf(photo);
    try {
      if (await erase(photo, mask.current!)) {
        history.current = [...history.current, before].slice(-HISTORY);
        setUndo(history.current.length);
        setChanged(true);
      }
      wipe();
    } catch {
      setError("No se pudo quitar. Revisa tu conexión la primera vez, o cierra otras aplicaciones e intenta de nuevo.");
    }
    setState("lista");
  }
  function back() {
    const before = history.current.pop();
    if (!before) return;
    photo.getContext("2d")!.drawImage(before, 0, 0);
    setUndo(history.current.length);
    wipe();
  }
  const busy = state === "trabajando";
  return (
    <div role="dialog" aria-modal="true" aria-label={`Editar ${name}`} className="fixed inset-0 z-50 flex flex-col bg-background pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]" data-photo-editor={state}>
      <header className="flex items-center justify-between gap-3 border-b px-4 py-2">
        <div className="min-w-0"><h2 className="font-semibold">Pinta lo que quieres quitar</h2><p className="text-sm text-text-2">{busy ? "Quitando… tarda unos segundos." : "Cubre el objeto completo, con su sombra."}</p></div>
        <button type="button" aria-label="Cerrar" disabled={busy} onClick={() => onClose(changed)} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-accent"><X className="h-5 w-5" aria-hidden /></button>
      </header>
      <div className="flex min-h-0 flex-1 items-center justify-center bg-subtle p-2">
        <canvas ref={view} width={size.width} height={size.height} aria-label="Foto para marcar" className={`max-h-full max-w-full touch-none select-none rounded-lg ${busy ? "animate-pulse" : "cursor-crosshair"}`}
          onPointerDown={(event) => stroke(event, true)} onPointerMove={(event) => stroke(event, false)} onPointerUp={() => { last.current = null; }} onPointerCancel={() => { last.current = null; }} />
      </div>
      <footer className="space-y-2 border-t px-4 py-3">
        {error && <p role="alert" className="text-sm text-danger-text">{error}</p>}
        <label className="flex min-h-11 items-center gap-3 text-sm font-semibold">Grosor<input type="range" min={2} max={14} step={1} value={brush} disabled={busy} onChange={(event) => setBrush(Number(event.target.value))} className="h-11 flex-1 accent-primary" /></label>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" className="h-11" disabled={busy || !marked} onClick={wipe}><RotateCcw className="h-4 w-4" aria-hidden />Borrar marca</Button>
          <Button variant="outline" className="h-11" disabled={busy || undo === 0} onClick={back}><Undo2 className="h-4 w-4" aria-hidden />Deshacer</Button>
          <Button className="h-12" disabled={busy || !marked} onClick={() => void remove()}><Eraser className="h-4 w-4" aria-hidden />{busy ? "Quitando…" : "Quitar lo marcado"}</Button>
          <Button variant="outline" className="h-12" disabled={busy} onClick={() => onClose(changed)}>Listo</Button>
        </div>
      </footer>
    </div>
  );
}
