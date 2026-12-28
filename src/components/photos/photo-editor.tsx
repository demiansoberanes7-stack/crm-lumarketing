"use client";

import { useEffect, useRef, useState } from "react";
import { Brush, Eraser, RefreshCw, RotateCcw, Sparkles, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fitSide, type Point } from "@/lib/photo-edit";
import { cutObject, erase, loadEraser, newCanvas, readPhoto, VERSIONS, type Reading } from "@/lib/photo-eraser";
import { cn } from "@/lib/utils";
import { PhotoDialog } from "./photo-dialog";

const MASK_SIDE = 1024;
const HISTORY = 4;
const MARK = "#e11d48";
type Tool = "ia" | "pincel" | "borrar";
const TOOLS: { id: Tool; label: string; Icon: typeof Brush }[] = [{ id: "ia", label: "Con IA", Icon: Sparkles }, { id: "pincel", label: "A mano", Icon: Brush }, { id: "borrar", label: "Desmarcar", Icon: Eraser }];

const copyOf = (canvas: HTMLCanvasElement) => { const [copy, context] = newCanvas(canvas.width, canvas.height); context.drawImage(canvas, 0, 0); return copy; };

/** Se raya encima de lo que sobra, la IA lo recorta completo y rellena el hueco. Todo pasa en este aparato. */
export function PhotoEditor({ photo, name, onClose }: { photo: HTMLCanvasElement; name: string; /** `true` si la foto cambió. */ onClose: (changed: boolean) => void }) {
  const view = useRef<HTMLCanvasElement>(null);
  const mask = useRef<HTMLCanvasElement | null>(null);
  const stroke = useRef<Point[]>([]);
  const reading = useRef<Promise<Reading> | null>(null);
  const history = useRef<HTMLCanvasElement[]>([]);
  /** Lo último que se quitó, para rellenarlo de otra forma. */
  const [redo, setRedo] = useState<{ mask: HTMLCanvasElement; version: number } | null>(null);
  const [undo, setUndo] = useState(0);
  const [changed, setChanged] = useState(false);
  const [marked, setMarked] = useState(false);
  const [tool, setTool] = useState<Tool>("ia");
  const [shadow, setShadow] = useState(true);
  const [brush, setBrush] = useState(5);
  const [state, setState] = useState<"lista" | "buscando" | "trabajando">("lista");
  const [error, setError] = useState("");
  const size = fitSide(photo.width, photo.height, MASK_SIDE);
  const side = Math.max(size.width, size.height);

  const line = (context: CanvasRenderingContext2D, points: Point[], width: number) => {
    context.lineCap = context.lineJoin = "round";
    context.lineWidth = width;
    context.beginPath();
    points.forEach((point, i) => (i ? context.lineTo(point.x * size.width, point.y * size.height) : context.moveTo(point.x * size.width, point.y * size.height)));
    if (points.length === 1) context.lineTo(points[0]!.x * size.width + 0.01, points[0]!.y * size.height);
    context.stroke();
  };
  const paint = () => {
    const canvas = view.current;
    if (!canvas) return;
    const context = canvas.getContext("2d")!;
    context.globalAlpha = 1;
    context.drawImage(photo, 0, 0, canvas.width, canvas.height);
    if (mask.current) { context.globalAlpha = 0.5; context.drawImage(mask.current, 0, 0); context.globalAlpha = 1; }
    if (tool === "ia" && stroke.current.length) {
      context.strokeStyle = "rgba(0,0,0,.45)"; line(context, stroke.current, side * 0.014);
      context.strokeStyle = "#fff"; line(context, stroke.current, side * 0.008);
    }
  };
  const read = () => (reading.current ??= readPhoto(photo).catch((cause) => { reading.current = null; throw cause; }));
  useEffect(() => {
    mask.current = newCanvas(size.width, size.height)[0];
    paint();
    // Se adelanta el trabajo mientras la persona ve la foto.
    void read().then(() => loadEraser()).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- la foto no cambia mientras el editor está abierto
  }, []);

  function trace(event: React.PointerEvent<HTMLCanvasElement>, start: boolean) {
    if (state !== "lista" || (!start && !stroke.current.length)) return;
    if (start) { event.currentTarget.setPointerCapture(event.pointerId); setError(""); }
    const box = event.currentTarget.getBoundingClientRect();
    const to = { x: Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)), y: Math.min(1, Math.max(0, (event.clientY - box.top) / box.height)) };
    const from = stroke.current.at(-1) ?? to;
    stroke.current.push(to);
    if (tool !== "ia") {
      const context = mask.current!.getContext("2d")!;
      context.globalCompositeOperation = tool === "borrar" ? "destination-out" : "source-over";
      context.strokeStyle = MARK;
      line(context, [from, to], (side * brush) / 100);
      context.globalCompositeOperation = "source-over";
      if (tool === "pincel") setMarked(true);
    }
    paint();
  }
  async function release() {
    const points = stroke.current;
    if (tool !== "ia" || !points.length || state !== "lista") { stroke.current = []; return; }
    setState("buscando");
    try {
      const cut = await cutObject(await read(), points, shadow);
      if (cut) {
        mask.current!.getContext("2d")!.drawImage(cut, 0, 0, size.width, size.height);
        setMarked(true);
      } else setError("No distinguí el objeto. Raya más al centro, enciérralo en un círculo o márcalo «A mano».");
    } catch {
      setTool("pincel");
      setError("La IA que recorta no pudo abrirse en este aparato. Marca el objeto completo a mano.");
    }
    stroke.current = [];
    setState("lista");
  }
  // Tras buscar, la marca nueva se dibuja ya sin el trazo.
  useEffect(paint);

  const wipe = () => { mask.current!.getContext("2d")!.clearRect(0, 0, size.width, size.height); setMarked(false); };

  async function fill(marks: HTMLCanvasElement, version: number) {
    setState("trabajando");
    setError("");
    try {
      if (version) photo.getContext("2d")!.drawImage(history.current.at(-1)!, 0, 0);
      else {
        const before = copyOf(photo);
        history.current = [...history.current, before].slice(-HISTORY);
      }
      if (await erase(photo, marks, version % VERSIONS)) { setRedo({ mask: marks, version }); setChanged(true); }
      setUndo(history.current.length);
      wipe();
      // La foto cambió: la IA la vuelve a leer en el siguiente trazo.
      reading.current = null;
    } catch {
      if (!version) history.current.pop();
      setError("No se pudo quitar. Revisa tu conexión la primera vez, o cierra otras aplicaciones e intenta de nuevo.");
    }
    setState("lista");
  }
  function back() {
    const before = history.current.pop();
    if (!before) return;
    photo.getContext("2d")!.drawImage(before, 0, 0);
    reading.current = null;
    setRedo(null);
    setUndo(history.current.length);
    wipe();
  }
  const busy = state !== "lista";
  const hint = state === "buscando" ? "La IA está recortando el objeto…" : state === "trabajando" ? "Quitando… tarda unos segundos."
    : tool === "ia" ? (marked ? "Quita lo marcado, o raya otro objeto para sumarlo." : "Basta un trazo encima: la IA marca el objeto completo.")
      : tool === "pincel" ? "Pinta el objeto completo, con su sombra." : "Pasa el dedo por lo que no quieres quitar.";
  return (
    <PhotoDialog name={name} title="Raya lo que quieres quitar" hint={hint} busy={busy} onClose={() => onClose(changed)} data-photo-editor={state}
      image={<canvas ref={view} width={size.width} height={size.height} aria-label="Foto para marcar" className={`max-h-full max-w-full touch-none select-none rounded-lg ${busy ? "animate-pulse" : "cursor-crosshair"}`}
        onPointerDown={(event) => trace(event, true)} onPointerMove={(event) => trace(event, false)} onPointerUp={() => void release()} onPointerCancel={() => { stroke.current = []; paint(); }} />}>
      {error && <p role="alert" className="text-sm text-danger-text">{error}</p>}
      <div role="group" aria-label="Cómo marcar" className="grid grid-cols-3 gap-2">
        {TOOLS.map(({ id, label, Icon }) => (
          <button key={id} type="button" aria-pressed={tool === id} disabled={busy} onClick={() => setTool(id)}
            className={cn("flex h-11 items-center justify-center gap-1.5 rounded-lg border text-sm font-semibold", tool === id ? "border-foreground bg-foreground text-background" : "border-border-strong hover:bg-accent")}><Icon className="h-4 w-4" aria-hidden />{label}</button>
        ))}
      </div>
      {tool === "ia"
        ? <label className="flex min-h-11 items-center gap-2 text-sm font-semibold"><input type="checkbox" className="h-5 w-5" checked={shadow} disabled={busy} onChange={(event) => setShadow(event.target.checked)} />Quitar también su sombra</label>
        : <label className="flex min-h-11 items-center gap-3 text-sm font-semibold">Grosor<input type="range" min={2} max={14} step={1} value={brush} disabled={busy} onChange={(event) => setBrush(Number(event.target.value))} className="h-11 flex-1 accent-primary" /></label>}
      <div className="grid grid-cols-2 gap-2">
        {redo && !marked
          ? <Button variant="outline" className="h-11" disabled={busy} onClick={() => void fill(redo.mask, redo.version + 1)}><RefreshCw className="h-4 w-4" aria-hidden />Otra versión</Button>
          : <Button variant="outline" className="h-11" disabled={busy || !marked} onClick={wipe}><RotateCcw className="h-4 w-4" aria-hidden />Borrar marca</Button>}
        <Button variant="outline" className="h-11" disabled={busy || undo === 0} onClick={back}><Undo2 className="h-4 w-4" aria-hidden />Deshacer</Button>
        <Button className="h-12" disabled={busy || !marked} onClick={() => void fill(copyOf(mask.current!), 0)}><Eraser className="h-4 w-4" aria-hidden />{state === "trabajando" ? "Quitando…" : "Quitar lo marcado"}</Button>
        <Button variant="outline" className="h-12" disabled={busy} onClick={() => onClose(changed)}>Listo</Button>
      </div>
    </PhotoDialog>
  );
}
