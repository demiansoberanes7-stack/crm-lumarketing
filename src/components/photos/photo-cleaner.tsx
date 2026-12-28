"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Download, ImagePlus, LoaderCircle, Share, TriangleAlert, X } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cleanNames, MAX_PHOTO_BYTES, MAX_PHOTOS, PHOTO_FIXES, PHOTO_TYPES, readAnswer, zipName, type PhotoFix } from "@/lib/photo-ai";
import { cn } from "@/lib/utils";

type Photo = { id: number; file: File; preview: string; state: "lista" | "limpiando" | "hecha" | "error"; error?: string; result?: Blob; resultUrl?: string };
type Stage = "elegir" | "limpiando" | "preparando" | "entregada" | "borrada";
const AT_ONCE = 2;
const RETRIES = 2;
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Las fotos viven solo en la memoria de esta pantalla: se mandan de una en una,
 * vuelven editadas y se descargan. Al vencer el tiempo o salir, desaparecen.
 */
export function PhotoCleaner({ minutes, ready }: { minutes: number; ready: boolean }) {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [fixes, setFixes] = useState<PhotoFix[]>(["objetos", "luz"]);
  const [title, setTitle] = useState("");
  const [stage, setStage] = useState<Stage>("elegir");
  const [message, setMessage] = useState("");
  const [expires, setExpires] = useState(0);
  const live = useRef<Photo[]>([]);
  const stop = useRef<AbortController | null>(null);
  const nextId = useRef(1);

  const store = useCallback((list: Photo[]) => { live.current = list; setPhotos(list); }, []);
  const patch = useCallback((id: number, next: Partial<Photo>) => store(live.current.map((photo) => (photo.id === id ? { ...photo, ...next } : photo))), [store]);
  const release = useCallback(() => {
    stop.current?.abort();
    for (const photo of live.current) { URL.revokeObjectURL(photo.preview); if (photo.resultUrl) URL.revokeObjectURL(photo.resultUrl); }
    live.current = [];
  }, []);
  useEffect(() => release, [release]);
  useEffect(() => {
    if (!expires) return;
    const timer = setTimeout(() => { release(); setPhotos([]); setExpires(0); setStage("borrada"); }, Math.max(0, expires - Date.now()));
    return () => clearTimeout(timer);
  }, [expires, release]);
  const busy = stage === "limpiando" || stage === "preparando";
  useEffect(() => {
    if (!busy) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);

  function add(files: FileList | null) {
    const chosen = Array.from(files ?? []);
    const good = chosen.filter((file) => PHOTO_TYPES.includes(file.type) && file.size <= MAX_PHOTO_BYTES);
    const room = MAX_PHOTOS - live.current.length;
    setMessage(good.length < chosen.length ? "Se dejaron fuera las que no son JPG, PNG o WebP, o pasan de 15 MB." : good.length > room ? `Máximo ${MAX_PHOTOS} fotos a la vez.` : "");
    store([...live.current, ...good.slice(0, room).map((file) => ({ id: nextId.current++, file, preview: URL.createObjectURL(file), state: "lista" as const }))]);
    setStage("elegir");
  }
  function remove(photo: Photo) {
    URL.revokeObjectURL(photo.preview);
    store(live.current.filter((item) => item.id !== photo.id));
  }

  async function clean(photo: Photo, signal: AbortSignal) {
    patch(photo.id, { state: "limpiando", error: undefined });
    for (let attempt = 0; ; attempt++) {
      const response = await fetch(`/api/photo-ai?arreglos=${fixes.join(",")}`, { method: "POST", headers: { "content-type": photo.file.type }, body: photo.file, signal, cache: "no-store" }).catch(() => null);
      if (signal.aborted) return patch(photo.id, { state: "lista" });
      const text = await response?.text().catch(() => "") ?? "";
      if (signal.aborted) return patch(photo.id, { state: "lista" });
      if (response && !response.ok) {
        let reason = "No se pudo enviar esta foto.";
        try { reason = (JSON.parse(text) as { error?: { message?: string } }).error?.message ?? reason; } catch { /* no era del CRM */ }
        return patch(photo.id, { state: "error", error: reason });
      }
      const answer = readAnswer(text);
      if ("image" in answer) {
        const result = new Blob([Uint8Array.from(atob(answer.image), (char) => char.charCodeAt(0))], { type: "image/jpeg" });
        return patch(photo.id, { state: "hecha", result, resultUrl: URL.createObjectURL(result) });
      }
      if (!answer.retry || attempt >= RETRIES) return patch(photo.id, { state: "error", error: answer.error });
      await pause(4_000 * (attempt + 1));
      if (signal.aborted) return patch(photo.id, { state: "lista" });
    }
  }

  async function start() {
    stop.current = new AbortController();
    const { signal } = stop.current;
    setMessage("");
    setExpires(0);
    setStage("limpiando");
    const queue = live.current.filter((photo) => photo.state !== "hecha");
    await Promise.all(Array.from({ length: AT_ONCE }, async () => { for (let photo = queue.shift(); photo && !signal.aborted; photo = queue.shift()) await clean(photo, signal); }));
    const done = live.current.filter((photo) => photo.result);
    if (signal.aborted || !done.length) return setStage("elegir");
    setStage("preparando");
    await download();
    setStage("entregada");
    setExpires(Date.now() + minutes * 60_000);
  }

  const results = () => {
    const done = live.current.filter((photo) => photo.result);
    const names = cleanNames(done.map((photo) => photo.file.name));
    return done.map((photo, index) => new File([photo.result!], names[index]!, { type: "image/jpeg" }));
  };
  async function download() {
    const files = results();
    if (!files.length) return;
    let blob: Blob = files[0]!;
    let name = files[0]!.name;
    if (files.length > 1) {
      const { zipSync } = await import("fflate");
      // Un JPG ya viene comprimido: volver a comprimirlo solo tarda.
      const entries = Object.fromEntries(await Promise.all(files.map(async (file) => [file.name, [new Uint8Array(await file.arrayBuffer()), { level: 0 }]] as const)));
      blob = new Blob([zipSync(entries as Parameters<typeof zipSync>[0]) as Uint8Array<ArrayBuffer>], { type: "application/zip" });
      name = zipName(title);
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
  const canShare = stage === "entregada" && typeof navigator !== "undefined" && Boolean(navigator.canShare?.({ files: results().slice(0, 1) })) && navigator.maxTouchPoints > 0;
  const finish = () => { release(); setPhotos([]); setExpires(0); setStage("borrada"); setMessage(""); };

  const done = photos.filter((photo) => photo.state === "hecha").length;
  const bad = photos.filter((photo) => photo.state === "error").length;
  const status: Record<Stage, string> = {
    elegir: photos.length ? `${photos.length === 1 ? "1 fotografía cargada" : `${photos.length} fotografías cargadas`}.` : "",
    limpiando: `Aplicando limpieza: ${done} de ${photos.length} listas. No cierres esta pantalla.`,
    preparando: "Preparando descarga…",
    entregada: "¡Tus fotografías están listas! Se han descargado en tu dispositivo y los archivos temporales del sistema han sido eliminados.",
    borrada: "Las fotografías se borraron de esta pantalla. El sistema no guardó ninguna copia.",
  };
  return (
    <div className="flex h-full flex-col" data-photo-stage={stage}>
      <PageHeader module="Inventario" title="Limpiar fotos con IA" description="Quita el desorden y mejora la luz. Las fotos no se guardan en el CRM." />
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6"><div className="mx-auto max-w-3xl space-y-5">
        <Link href="/catalog" className="inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-4">Volver a Inventario</Link>
        {!ready && (
          <section role="note" className="space-y-1 rounded-lg border bg-card p-4 text-sm">
            <h2 className="font-semibold">Falta conectar la IA de fotos</h2>
            <p className="text-text-2">Quien administra la instancia crea una clave en openrouter.ai, le pone saldo y la guarda en Hostinger con el nombre <code>PHOTO_AI_API_KEY</code>. Después se reinicia la aplicación.</p>
          </section>
        )}
        {ready && !busy && (
          <label className="flex min-h-28 cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border-strong bg-card p-4 text-center text-sm font-semibold hover:border-foreground focus-within:ring-2 focus-within:ring-ring">
            <ImagePlus className="h-6 w-6" aria-hidden />{photos.length ? "Agregar más fotos" : "Elegir fotos"}
            <span className="font-normal text-text-2">Hasta {MAX_PHOTOS}, de 15 MB cada una</span>
            <input type="file" multiple accept={PHOTO_TYPES.join(",")} className="sr-only" onChange={(event) => { add(event.target.files); event.target.value = ""; }} />
          </label>
        )}
        {status[stage] && <p role="status" className={cn("text-sm font-semibold", stage === "entregada" && "text-success-text")}>{status[stage]}</p>}
        {message && <p role="alert" className="text-sm text-danger-text">{message}</p>}
        {photos.length > 0 && (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">{photos.map((photo) => (
            <li key={photo.id} data-photo={photo.state} className="overflow-hidden rounded-lg border bg-card">
              <div className="relative aspect-[4/3] bg-subtle">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photo.resultUrl ?? photo.preview} alt={photo.file.name} className="h-full w-full object-cover" />
                {!busy && stage === "elegir" && photo.state !== "hecha" && <button type="button" aria-label={`Quitar ${photo.file.name}`} onClick={() => remove(photo)} className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center"><span className="rounded-full bg-background p-1.5 shadow"><X className="h-4 w-4" /></span></button>}
              </div>
              <p className="flex items-start gap-1.5 p-2 text-xs">
                {photo.state === "limpiando" ? <LoaderCircle className="h-4 w-4 shrink-0 animate-spin" aria-hidden /> : photo.state === "hecha" ? <Check className="h-4 w-4 shrink-0 text-success-text" aria-hidden /> : photo.state === "error" ? <TriangleAlert className="h-4 w-4 shrink-0 text-danger-text" aria-hidden /> : null}
                <span className="min-w-0 break-words">{photo.state === "error" ? photo.error : photo.state === "limpiando" ? "Limpiando…" : photo.state === "hecha" ? "Lista" : photo.file.name}</span>
              </p>
            </li>
          ))}</ul>
        )}
        {stage === "elegir" && photos.length > 0 && (
          <div className="space-y-4 rounded-lg border bg-card p-4">
            <fieldset><legend className="font-bold">Qué quieres arreglar</legend>
              {(Object.keys(PHOTO_FIXES) as PhotoFix[]).map((key) => <label key={key} className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5" checked={fixes.includes(key)} onChange={(event) => setFixes(event.target.checked ? [...fixes, key] : fixes.filter((item) => item !== key))} />{PHOTO_FIXES[key].label}</label>)}
            </fieldset>
            {photos.length > 1 && <label className="block text-sm font-semibold">Nombre para el archivo<Input className="mt-1 h-11" maxLength={60} placeholder="Propiedad" value={title} onChange={(event) => setTitle(event.target.value)} /></label>}
            <Button className="min-h-11 w-full sm:w-auto" disabled={!fixes.length} onClick={() => void start()}>{bad ? "Reintentar las que faltan" : "Limpiar y descargar"}</Button>
            <p className="text-xs text-text-2">Se envían a un servicio de IA que no las conserva. Cada foto tiene costo en tu cuenta de IA.</p>
          </div>
        )}
        {busy && <Button variant="outline" className="min-h-11" onClick={() => stop.current?.abort()}>Cancelar</Button>}
        {stage === "entregada" && (
          <div className="space-y-3 rounded-lg border bg-card p-4">
            <p className="text-sm">Revísalas antes de publicarlas: la IA puede cambiar detalles y el comprador debe ver la propiedad como es.</p>
            {bad > 0 && <p role="alert" className="text-sm text-danger-text">{bad === 1 ? "Una foto no se pudo limpiar" : `${bad} fotos no se pudieron limpiar`} y no {bad === 1 ? "va" : "van"} en la descarga.</p>}
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" className="min-h-11" onClick={() => void download()}><Download className="h-4 w-4" aria-hidden /> Volver a descargar</Button>
              {canShare && <Button variant="outline" className="min-h-11" onClick={() => void navigator.share({ files: results() }).catch(() => undefined)}><Share className="h-4 w-4" aria-hidden /> Guardar en Fotos</Button>}
              {bad > 0 && <Button variant="outline" className="min-h-11" onClick={() => void start()}>Reintentar las que faltan</Button>}
              <Button className="min-h-11" onClick={finish}>Ya las tengo, borrar</Button>
            </div>
            <p className="text-xs text-text-2">El sistema no guardó copias. Siguen solo en esta pantalla {minutes} minutos más, o hasta que la cierres.</p>
          </div>
        )}
      </div></div>
    </div>
  );
}
