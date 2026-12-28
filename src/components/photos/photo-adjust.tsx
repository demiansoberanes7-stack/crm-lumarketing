"use client";

import { useEffect, useRef, useState } from "react";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { adjustPhoto, AUTO, fitSide, PRESETS, SETTING_GROUPS, type PhotoSettings } from "@/lib/photo-edit";
import { newCanvas } from "@/lib/photo-eraser";
import { cn } from "@/lib/utils";
import { PhotoDialog } from "./photo-dialog";

const VIEW_SIDE = 900;
const same = (a: PhotoSettings, b: PhotoSettings) => (Object.keys(a) as (keyof PhotoSettings)[]).every((key) => a[key] === b[key]);

/** Luz, color y detalle. La vista previa usa la misma cuenta que la foto final. */
export function PhotoAdjust({ photo, name, value, many, onClose }: {
  photo: HTMLCanvasElement; name: string; value: PhotoSettings; /** Hay más fotos a las que aplicar lo mismo. */ many: boolean;
  /** Sin ajustes: se cerró sin guardar. */ onClose: (settings: PhotoSettings | null, all: boolean) => void;
}) {
  const view = useRef<HTMLCanvasElement>(null);
  const source = useRef<ImageData | null>(null);
  const [settings, setSettings] = useState(value);
  const [group, setGroup] = useState(0);
  const [before, setBefore] = useState(false);
  const size = fitSide(photo.width, photo.height, VIEW_SIDE);

  useEffect(() => {
    const [canvas, context] = newCanvas(size.width, size.height);
    context.drawImage(photo, 0, 0, size.width, size.height);
    source.current = context.getImageData(0, 0, size.width, size.height);
    canvas.width = canvas.height = 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- la foto no cambia mientras está abierta
  }, []);
  useEffect(() => {
    // Una vez por cuadro: al arrastrar un control llegan muchos cambios juntos.
    const frame = requestAnimationFrame(() => {
      const context = view.current?.getContext("2d");
      if (!context || !source.current) return;
      const pixels = new ImageData(new Uint8ClampedArray(source.current.data), size.width, size.height);
      if (!before) adjustPhoto(pixels.data, size.width, size.height, settings);
      context.putImageData(pixels, 0, 0);
    });
    return () => cancelAnimationFrame(frame);
  }, [settings, before, size.width, size.height]);

  return (
    <PhotoDialog name={name} title="Luz y color" hint={before ? "Así estaba." : "Mantén presionada la foto para ver el antes."} onClose={() => onClose(null, false)} data-photo-adjust=""
      image={<canvas ref={view} width={size.width} height={size.height} aria-label="Vista previa" className="max-h-full max-w-full touch-none select-none rounded-lg [-webkit-touch-callout:none]"
        onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); setBefore(true); }} onPointerUp={() => setBefore(false)} onPointerCancel={() => setBefore(false)} onContextMenu={(event) => event.preventDefault()} />}>
      <div role="group" aria-label="Estilos" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
        {PRESETS.map((preset) => (
          <button key={preset.name} type="button" aria-pressed={same(preset.settings, settings)} onClick={() => setSettings(preset.settings)}
            className={cn("h-11 shrink-0 rounded-full border px-4 text-sm font-semibold", same(preset.settings, settings) ? "border-foreground bg-foreground text-background" : "border-border-strong hover:bg-accent")}>{preset.name}</button>
        ))}
      </div>
      <div role="tablist" aria-label="Ajustes" className="grid grid-cols-3 border-b">
        {SETTING_GROUPS.map((item, index) => (
          <button key={item.title} type="button" role="tab" aria-selected={group === index} onClick={() => setGroup(index)} className={cn("h-11 border-b-2 text-sm font-semibold", group === index ? "border-foreground" : "border-transparent text-text-2")}>{item.title}</button>
        ))}
      </div>
      <div className="h-44 overflow-y-auto overscroll-contain">
        {SETTING_GROUPS[group]!.items.map(({ key, label, min }) => (
          <label key={key} className="grid min-h-11 grid-cols-[7.5rem_1fr_2.75rem] items-center gap-3 text-sm font-semibold">
            {label}
            <input type="range" min={min} max={100} step={1} value={settings[key]} onChange={(event) => setSettings((current) => ({ ...current, [key]: Number(event.target.value) }))} onDoubleClick={() => setSettings((current) => ({ ...current, [key]: 0 }))} className="h-11 w-full touch-pan-y accent-primary" />
            <span className="text-right font-normal tabular-nums text-text-2">{settings[key] > 0 && min < 0 ? "+" : ""}{settings[key]}</span>
          </label>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" className="h-12 flex-1" disabled={same(settings, AUTO)} onClick={() => setSettings(AUTO)}><RotateCcw className="h-4 w-4" aria-hidden />Restablecer</Button>
        {many && <Button variant="outline" className="h-12 flex-1" onClick={() => onClose(settings, true)}>Usar en todas</Button>}
        <Button className="h-12 flex-1" onClick={() => onClose(settings, false)}>Guardar</Button>
      </div>
    </PhotoDialog>
  );
}
