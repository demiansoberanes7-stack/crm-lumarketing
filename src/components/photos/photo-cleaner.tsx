"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Download, Eraser, ImagePlus, Share, SlidersHorizontal, X } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { adjustPhoto, AUTO, cleanNames, fitSide, MAX_PHOTO_BYTES, MAX_PHOTOS, PHOTO_TYPES, zipName, type PhotoSettings } from "@/lib/photo-edit";
import { newCanvas } from "@/lib/photo-eraser";
import { PhotoAdjust } from "./photo-adjust";
import { PhotoEditor } from "./photo-editor";

/** `base` ya trae lo que se quitó; `shown` es lo que se ve y se descarga, con sus ajustes. */
type Photo = { id: number; name: string; base: Blob; settings: PhotoSettings; edited: boolean; shown: Blob; url: string };
const QUALITY = 0.93;

const toBlob = (canvas: HTMLCanvasElement) => new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("sin imagen"))), "image/jpeg", QUALITY));
async function toCanvas(source: Blob): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(source);
  try {
    // `<img>` y no `createImageBitmap`: endereza la foto del teléfono en todos los navegadores.
    const image = new Image();
    image.src = url;
    await image.decode();
    const { width, height } = fitSide(image.naturalWidth, image.naturalHeight);
    const [canvas, context] = newCanvas(width, height);
    context.fillStyle = "#fff";
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    return canvas;
  } finally { URL.revokeObjectURL(url); }
}
async function render(canvas: HTMLCanvasElement, settings: PhotoSettings): Promise<Blob> {
  if (Object.values(settings).every((value) => value === 0)) return toBlob(canvas);
  const [copy, context] = newCanvas(canvas.width, canvas.height);
  context.drawImage(canvas, 0, 0);
  const pixels = context.getImageData(0, 0, copy.width, copy.height);
  adjustPhoto(pixels.data, copy.width, copy.height, settings);
  context.putImageData(pixels, 0, 0);
  const blob = await toBlob(copy);
  // Safari tarda en soltar la memoria de un lienzo si no se vacía.
  copy.width = copy.height = 0;
  return blob;
}

/** Limpiar fotos sin mandarlas a ningún lado: la luz y el borrado corren en este aparato y no cuestan. */
export function PhotoCleaner() {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState("");
  const [editing, setEditing] = useState<{ id: number; canvas: HTMLCanvasElement; mode: "quitar" | "ajustar" } | null>(null);
  const live = useRef<Photo[]>([]);
  const nextId = useRef(1);
  const store = useCallback((list: Photo[]) => { live.current = list; setPhotos(list); }, []);
  useEffect(() => () => { for (const photo of live.current) URL.revokeObjectURL(photo.url); }, []);
  const replace = (id: number, next: Partial<Photo>) => store(live.current.map((photo) => {
    if (photo.id !== id) return photo;
    if (next.shown) { URL.revokeObjectURL(photo.url); return { ...photo, ...next, url: URL.createObjectURL(next.shown) }; }
    return { ...photo, ...next };
  }));

  async function add(files: FileList | null) {
    const chosen = Array.from(files ?? []);
    if (!chosen.length) return;
    const good = chosen.filter((file) => PHOTO_TYPES.includes(file.type) && file.size <= MAX_PHOTO_BYTES).slice(0, Math.max(0, MAX_PHOTOS - live.current.length));
    let left = chosen.length - good.length;
    for (const [index, file] of good.entries()) {
      setBusy(`Mejorando la luz: ${index + 1} de ${good.length}…`);
      try {
        const canvas = await toCanvas(file);
        const base = await toBlob(canvas);
        const shown = await render(canvas, AUTO);
        canvas.width = canvas.height = 0;
        store([...live.current, { id: nextId.current++, name: file.name, base, settings: AUTO, edited: false, shown, url: URL.createObjectURL(shown) }]);
      } catch { left++; }
    }
    setBusy("");
    setMessage(left ? `${left === 1 ? "Una foto no se agregó" : `${left} fotos no se agregaron`}. Usa JPG, PNG o WebP de hasta 25 MB, máximo ${MAX_PHOTOS} a la vez.` : "");
  }
  function remove(photo: Photo) {
    URL.revokeObjectURL(photo.url);
    store(live.current.filter((item) => item.id !== photo.id));
  }
  async function adjust(list: Photo[], settings: PhotoSettings) {
    for (const [index, photo] of list.entries()) {
      setBusy(list.length > 1 ? `Ajustando ${index + 1} de ${list.length}…` : "Ajustando la foto…");
      const canvas = await toCanvas(photo.base);
      replace(photo.id, { settings, shown: await render(canvas, settings) });
      canvas.width = canvas.height = 0;
    }
    setBusy("");
  }
  function open(photo: Photo, mode: "quitar" | "ajustar") {
    setBusy("Abriendo la foto…");
    void toCanvas(photo.base).then((canvas) => setEditing({ id: photo.id, canvas, mode })).finally(() => setBusy(""));
  }
  function closeAdjust(settings: PhotoSettings | null, all: boolean) {
    const { id, canvas } = editing!;
    setEditing(null);
    canvas.width = canvas.height = 0;
    if (settings) void adjust(live.current.filter((photo) => all || photo.id === id), settings);
  }
  async function closeEditor(changed: boolean) {
    const { id, canvas } = editing!;
    setEditing(null);
    if (changed) {
      setBusy("Guardando los cambios…");
      const photo = live.current.find((item) => item.id === id)!;
      replace(id, { base: await toBlob(canvas), shown: await render(canvas, photo.settings), edited: true });
      setBusy("");
    }
    canvas.width = canvas.height = 0;
  }

  const results = () => {
    const names = cleanNames(live.current.map((photo) => photo.name));
    return live.current.map((photo, index) => new File([photo.shown], names[index]!, { type: "image/jpeg" }));
  };
  async function download() {
    const files = results();
    let blob: Blob = files[0]!;
    let name = files[0]!.name;
    if (files.length > 1) {
      setBusy("Preparando la descarga…");
      const { zipSync } = await import("fflate");
      // Un JPG ya viene comprimido: volver a comprimirlo solo tarda.
      const entries = Object.fromEntries(await Promise.all(files.map(async (file) => [file.name, [new Uint8Array(await file.arrayBuffer()), { level: 0 }]] as const)));
      blob = new Blob([zipSync(entries as Parameters<typeof zipSync>[0]) as Uint8Array<ArrayBuffer>], { type: "application/zip" });
      name = zipName(title);
      setBusy("");
    }
    const url = URL.createObjectURL(blob);
    const link = Object.assign(document.createElement("a"), { href: url, download: name });
    document.body.append(link);
    link.click();
    link.remove();
    // Soltarla enseguida cortaría una descarga lenta.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
  /** En el teléfono, el menú de compartir permite guardarlas directo en Fotos. */
  const canShare = photos.length > 0 && typeof navigator !== "undefined" && navigator.maxTouchPoints > 0 && Boolean(navigator.canShare?.({ files: results().slice(0, 1) }));

  const nameOf = (id: number) => photos.find((photo) => photo.id === id)?.name ?? "foto";

  return (
    <div className="flex h-full flex-col" data-photo-stage={busy ? "trabajando" : "lista"}>
      <PageHeader module="Inventario" title="Limpiar fotos" description="Mejora la luz y quita lo que sobra. Gratis y dentro de tu aparato: las fotos no se envían a ningún lado." />
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6"><div className="mx-auto max-w-3xl space-y-5">
        <Link href="/catalog" className="inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-4">Volver a Inventario</Link>
        <label className="flex min-h-28 cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border-strong bg-card p-4 text-center text-sm font-semibold hover:border-foreground focus-within:ring-2 focus-within:ring-ring">
          <ImagePlus className="h-6 w-6" aria-hidden />{photos.length ? "Agregar más fotos" : "Elegir fotos"}
          <span className="font-normal text-text-2">Hasta {MAX_PHOTOS}. La luz se mejora sola al agregarlas.</span>
          <input type="file" multiple disabled={busy !== ""} accept={PHOTO_TYPES.join(",")} className="sr-only" onChange={(event) => { void add(event.target.files).then(() => undefined); event.target.value = ""; }} />
        </label>
        {busy && <p role="status" className="text-sm font-semibold">{busy}</p>}
        {message && <p role="alert" className="text-sm text-danger-text">{message}</p>}
        {photos.length > 0 && (
          <ul className="grid gap-3 sm:grid-cols-2">{photos.map((photo) => (
            <li key={photo.id} data-photo={photo.edited ? "editada" : "lista"} className="overflow-hidden rounded-lg border bg-card">
              <div className="relative aspect-[4/3] bg-subtle">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photo.url} alt={photo.name} className="h-full w-full object-contain" />
                <button type="button" aria-label={`Quitar ${photo.name}`} disabled={busy !== ""} onClick={() => remove(photo)} className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center"><span className="rounded-full bg-background p-1.5 shadow"><X className="h-4 w-4" /></span></button>
              </div>
              <div className="space-y-2 p-3">
                <Button variant="outline" className="h-11 w-full" disabled={busy !== ""} aria-label={`Quitar objetos de ${photo.name}`} onClick={() => open(photo, "quitar")}><Eraser className="h-4 w-4" aria-hidden />Quitar objetos o personas</Button>
                <Button variant="outline" className="h-11 w-full" disabled={busy !== ""} aria-label={`Ajustar luz y color de ${photo.name}`} onClick={() => open(photo, "ajustar")}><SlidersHorizontal className="h-4 w-4" aria-hidden />Luz, sombras y color</Button>
                <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5" disabled={busy !== ""} checked={photo.settings.auto > 0} onChange={() => void adjust([photo], { ...photo.settings, auto: photo.settings.auto ? 0 : 100 })} />Mejora automática</label>
              </div>
            </li>
          ))}</ul>
        )}
        {photos.length > 0 && (
          <div className="space-y-4 rounded-lg border bg-card p-4">
            {photos.length > 1 && <label className="block text-sm font-semibold">Nombre para el archivo<Input className="mt-1 h-11" maxLength={60} placeholder="Propiedad" value={title} onChange={(event) => setTitle(event.target.value)} /></label>}
            <div className="flex flex-wrap gap-2">
              <Button className="min-h-11" disabled={busy !== ""} onClick={() => void download()}><Download className="h-4 w-4" aria-hidden />Descargar</Button>
              {canShare && <Button variant="outline" className="min-h-11" disabled={busy !== ""} onClick={() => void navigator.share({ files: results() }).catch(() => undefined)}><Share className="h-4 w-4" aria-hidden />Guardar en Fotos</Button>}
            </div>
            <p className="text-xs text-text-2">Quita lo que está de paso, no los daños: quien compra debe ver la propiedad como es. Al salir de esta pantalla las fotos se borran.</p>
          </div>
        )}
      </div></div>
      {editing?.mode === "ajustar" && <PhotoAdjust photo={editing.canvas} name={nameOf(editing.id)} value={photos.find((photo) => photo.id === editing.id)?.settings ?? AUTO} many={photos.length > 1} onClose={closeAdjust} />}
      {editing?.mode === "quitar" && <PhotoEditor photo={editing.canvas} name={nameOf(editing.id)} onClose={(changed) => void closeEditor(changed)} />}
    </div>
  );
}
