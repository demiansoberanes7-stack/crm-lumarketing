"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Globe, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { LinkListing } from "@/lib/catalog/link-import";
import { webHref } from "@/lib/safe-url";

const EXTENSIONS: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const AT_ONCE = 3;

const post = (path: string, url: string, signal: AbortSignal) =>
  fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url }), signal });

/** Trae las fotos en su orden hasta llenar los lugares; las que no se dejan leer ceden el suyo a la siguiente. */
async function bringPhotos(urls: string[], max: number, signal: AbortSignal, onProgress: (done: number) => void): Promise<File[]> {
  const photos: File[] = [];
  for (let from = 0; from < urls.length && photos.length < max; from += AT_ONCE) {
    const batch = await Promise.all(urls.slice(from, from + AT_ONCE).map(async (url) => {
      try {
        const response = await post("/api/catalog/from-link/photo", url, signal);
        return response.ok ? await response.blob() : null;
      } catch { return null; }
    }));
    signal.throwIfAborted();
    for (const blob of batch) {
      if (blob && photos.length < max) photos.push(new File([blob], `foto-${photos.length + 1}.${EXTENSIONS[blob.type] ?? "jpg"}`, { type: blob.type }));
    }
    onProgress(photos.length);
  }
  return photos;
}

/** Pide el link, lee el anuncio y entrega sus datos para revisarlos en el formulario. No guarda nada. */
export function LinkImportDialog({ title, maxPhotos, onReady, onManual, onBack, onClose }: {
  title: string;
  maxPhotos: number;
  onReady: (listing: LinkListing, photos: File[]) => void;
  onManual: () => void;
  onBack: () => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const [link, setLink] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const work = useRef<AbortController | null>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") close.current(); };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); work.current?.abort(); };
  }, []);
  const busy = Boolean(status);

  async function read(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const url = webHref(link);
    if (!url) { setError("Pega el link completo del anuncio."); return; }
    const controller = new AbortController();
    work.current = controller;
    setError("");
    setStatus("Leyendo la página…");
    try {
      const response = await post("/api/catalog/from-link", url, controller.signal);
      const data = await response.json().catch(() => null) as { listing?: LinkListing; error?: { message?: string } } | null;
      if (!response.ok || !data?.listing) {
        setError(data?.error?.message ?? "No se pudo leer el link. Intenta de nuevo.");
        return;
      }
      const { listing } = data;
      if (listing.photos.length) setStatus("Trayendo las fotos…");
      const photos = await bringPhotos(listing.photos, maxPhotos, controller.signal, (done) => setStatus(`Trayendo las fotos… ${done}`));
      onReady(listing, photos);
    } catch {
      if (!controller.signal.aborted) setError("No se pudo leer el link. Revisa tu conexión e intenta de nuevo.");
    } finally {
      if (!controller.signal.aborted) setStatus("");
    }
  }

  return (
    <div className="sheet-overlay fixed inset-0 z-50 flex items-end justify-center bg-overlay sm:items-center sm:p-4">
      <form role="dialog" aria-modal="true" aria-labelledby={titleId} noValidate onSubmit={(event) => void read(event)} className="sheet sheet-flush flex max-h-[92dvh] w-full max-w-md flex-col rounded-t-2xl border bg-card shadow-xl sm:rounded-2xl">
        <div className="sheet-head flex items-start justify-between gap-3 border-b px-4 py-4 sm:px-5">
          <div className="min-w-0">
            <h3 id={titleId} className="font-semibold">{title}</h3>
            <p className="mt-0.5 text-sm text-text-2">Desde un link</p>
          </div>
          <button type="button" aria-label="Cerrar" onClick={onClose} className="-mr-2 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-text-2 hover:bg-accent"><X className="h-5 w-5" aria-hidden /></button>
        </div>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
          <div className="space-y-1.5">
            <Label htmlFor="link-anuncio">Link del anuncio</Label>
            <div className="relative">
              <Globe className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-text-3" aria-hidden />
              <Input id="link-anuncio" type="url" inputMode="url" autoComplete="off" className="h-12 !pl-10" placeholder="https://…" value={link} disabled={busy} onChange={(event) => { setLink(event.target.value); setError(""); }} />
            </div>
            <p className="text-sm text-text-2">Se llenan los datos y las fotos que traiga la página. Tú revisas todo antes de guardar.</p>
          </div>
          <p className="rounded-xl border bg-subtle p-3 text-sm text-text-2"><strong className="font-semibold text-foreground">Usa anuncios tuyos o con permiso.</strong> Las fotos y los textos de otra persona pueden tener derechos de autor.</p>
          {status && <p role="status" className="text-sm font-medium">{status}</p>}
          {error && (
            <div role="alert" className="space-y-3 rounded-xl border border-danger-soft bg-danger-tint p-3 text-sm text-danger-text">
              <p>{error}</p>
              <Button type="button" variant="outline" className="h-11 w-full bg-card" onClick={onManual}>Llenar a mano</Button>
            </div>
          )}
        </div>
        <div className="sheet-foot flex gap-2 border-t px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3 sm:px-5">
          <Button type="button" variant="outline" className="h-11 flex-1" onClick={onBack}>Atrás</Button>
          <Button type="submit" className="h-11 flex-[2]" disabled={busy || !link.trim()}>{busy ? "Leyendo…" : "Leer link"}</Button>
        </div>
      </form>
    </div>
  );
}
