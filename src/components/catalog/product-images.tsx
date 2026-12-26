"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  DndContext,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { ChevronLeft, ChevronRight, ImageOff, Star, Trash2, Upload } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { ProductImageDto } from "@/lib/catalog/dto";

/**
 * Tira de fotos de un producto, dentro del modal de alta/edición.
 *
 * Sube **al instante**, no al pulsar «Guardar cambios»: el producto ya existe
 * cuando se edita, y un archivo pendiente en memoria que se pierde al cerrar el
 * modal es la peor forma de fallar una subida. Por eso el modal de creación no
 * la muestra —no hay `product_id` al que colgar la fila— y lo dice en pantalla
 * en vez de dejar un botón que no hace nada.
 */

/** Lo que el `<input accept>` ofrece; la validación real va por firma de bytes en el servidor. */
const ACCEPT = ".jpg,.jpeg,.png,.webp,.gif,image/jpeg,image/png,image/webp,image/gif";

/** Las fichas PDF se generan con estas fotos: 1600 px basta y evita PDFs enormes. */
const MAX_UPLOAD_SIDE = 1600;

export async function optimizeProductImage(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || file.type === "image/gif") return file;
  try {
    const bitmap = await createImageBitmap(file);
    const longest = Math.max(bitmap.width, bitmap.height);
    if (longest <= MAX_UPLOAD_SIDE) {
      bitmap.close();
      return file;
    }
    const scale = MAX_UPLOAD_SIDE / longest;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) {
      bitmap.close();
      return file;
    }
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.86)
    );
    if (!blob || blob.size >= file.size) return file;
    return new File(
      [blob],
      `${file.name.replace(/\.[^.]+$/, "")}.jpg`,
      { type: "image/jpeg" }
    );
  } catch {
    return file;
  }
}

/** Recorta una foto al formato vertical exacto que consumen las fichas. */
export async function createFichaVariant(file: File, focusX = 50, focusY = 50): Promise<File> {
  const bitmap = await createImageBitmap(file);
  try {
    const targetWidth = 1080;
    const targetHeight = 1350;
    const targetRatio = targetWidth / targetHeight;
    let sourceX = 0;
    let sourceY = 0;
    let sourceWidth = bitmap.width;
    let sourceHeight = bitmap.height;
    if (bitmap.width / bitmap.height > targetRatio) {
      sourceWidth = bitmap.height * targetRatio;
      sourceX = (bitmap.width - sourceWidth) * Math.max(0, Math.min(100, focusX)) / 100;
    } else {
      sourceHeight = bitmap.width / targetRatio;
      sourceY = (bitmap.height - sourceHeight) * Math.max(0, Math.min(100, focusY)) / 100;
    }
    const canvas = document.createElement("canvas");
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("No se pudo crear el recorte para ficha.");
    context.drawImage(bitmap, sourceX, sourceY, sourceWidth, sourceHeight, 0, 0, targetWidth, targetHeight);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
    if (!blob) throw new Error("No se pudo generar la imagen para ficha.");
    return new File([blob], `${file.name.replace(/\.[^.]+$/, "")}.ficha.jpg`, { type: "image/jpeg" });
  } finally {
    bitmap.close();
  }
}

type Props = {
  productId: string | null;
  productName: string;
};

export function ProductImages({ productId, productName }: Props) {
  const [images, setImages] = useState<ProductImageDto[]>([]);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [optimized, setOptimized] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState<ProductImageDto | null>(null);
  const [focusX, setFocusX] = useState(50);
  const [focusY, setFocusY] = useState(50);
  const fileRef = useRef<HTMLInputElement>(null);
  const zoomIndex = zoom ? images.findIndex((image) => image.id === zoom.id) : -1;

  const navigateZoom = useCallback((direction: -1 | 1) => {
    if (images.length < 2) return;
    setZoom((current) => {
      if (!current) return current;
      const currentIndex = images.findIndex((image) => image.id === current.id);
      const nextIndex = (currentIndex + direction + images.length) % images.length;
      return images[nextIndex] ?? current;
    });
    setFocusX(50);
    setFocusY(50);
  }, [images]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } })
  );

  const refetch = useCallback(async () => {
    if (!productId) return;
    const res = await fetch(`/api/catalog/${productId}/images`).catch(() => null);
    if (!res?.ok) {
      setFailed(true);
      return;
    }
    const data = (await res.json()) as { images: ProductImageDto[] };
    setImages(data.images);
    setZoom((current) => current ? data.images.find((image) => image.id === current.id) ?? current : null);
    setFailed(false);
  }, [productId]);

  useEffect(() => {
    setImages([]);
    setFailed(false);
    setError(null);
    void refetch();
  }, [refetch]);

  useEffect(() => {
    if (!zoom) return;
    function handleKeyDown(event: KeyboardEvent) {
      const target = event.target;
      const editingText = target instanceof HTMLElement && (target.matches("input, textarea, select") || target.isContentEditable);
      if (event.key === "ArrowLeft") {
        if (editingText) return;
        event.preventDefault();
        navigateZoom(-1);
      } else if (event.key === "ArrowRight") {
        if (editingText) return;
        event.preventDefault();
        navigateZoom(1);
      } else if (event.key === "Escape") {
        setZoom(null);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [zoom, navigateZoom]);

  async function upload(files: FileList | null) {
    if (!productId || !files || files.length === 0) return;
    setBusy(true);
    setError(null);
    setOptimized(0);
    // De una en una: el servidor decide el tope por producto y hay que respetar
    // el orden en que el usuario las eligió.
    for (const file of Array.from(files)) {
      const uploadFile = await optimizeProductImage(file);
      if (uploadFile !== file) setOptimized((count) => count + 1);
      let fichaFile: File;
      try {
        fichaFile = await createFichaVariant(uploadFile);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : `No se pudo preparar «${file.name}» para la ficha.`);
        setBusy(false);
        return;
      }
      const form = new FormData();
      form.set("file", uploadFile);
      form.set("ficha", fichaFile);
      const res = await fetch(`/api/catalog/${productId}/images`, {
        method: "POST",
        body: form,
      }).catch(() => null);
      if (!res?.ok) {
        const data = (await res?.json().catch(() => null)) as
          | { error?: { message?: string } }
          | null;
        setError(
          data?.error?.message ??
            `No se pudo subir «${file.name}». Comprueba el formato y el tamaño.`
        );
        setBusy(false);
        await refetch();
        return;
      }
      const created = (await res.json()) as { image: ProductImageDto };
      setImages((prev) => [...prev, created.image]);
    }
    setBusy(false);
    if (fileRef.current) fileRef.current.value = "";
  }

  async function patch(body: Record<string, unknown>) {
    if (!productId) return;
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/catalog/${productId}/images`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    const data = await res?.json().catch(() => null) as
      | { images?: ProductImageDto[]; error?: { message?: string } }
      | null;
    setBusy(false);
    if (!res?.ok || !data?.images) {
      setError(data?.error?.message ?? "No se pudo actualizar la tira de fotos.");
      void refetch();
      return;
    }
    setImages(data.images);
  }

  async function remove(image: ProductImageDto) {
    if (!productId) return;
    setBusy(true);
    const res = await fetch(`/api/catalog/images/${image.id}`, { method: "DELETE" }).catch(
      () => null
    );
    setBusy(false);
    if (!res?.ok) {
      setError("No se pudo quitar la foto.");
      return;
    }
    setImages((prev) => prev.filter((i) => i.id !== image.id));
    if (zoom?.id === image.id) setZoom(null);
  }

  async function saveCrop() {
    if (!zoom) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(zoom.url);
      if (!response.ok) throw new Error("No se pudo leer la foto original.");
      const blob = await response.blob();
      const mimeType = blob.type || zoom.mimeType;
      const extension = mimeType === "image/png" ? "png" : mimeType === "image/webp" ? "webp" : "jpg";
      const source = new File([blob], `foto.${extension}`, { type: mimeType });
      const ficha = await createFichaVariant(source, focusX, focusY);
      const form = new FormData();
      form.set("ficha", ficha);
      const result = await fetch(`/api/catalog/images/${zoom.id}/ficha`, { method: "POST", body: form });
      const payload = await result.json().catch(() => null) as { error?: { message?: string } } | null;
      if (!result.ok) throw new Error(payload?.error?.message ?? "No se pudo guardar el encuadre.");
      await refetch();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo guardar el encuadre.");
    } finally {
      setBusy(false);
    }
  }

  function onDragEnd(event: DragEndEvent) {
    const from = event.active.id;
    const to = event.over?.id;
    if (!to || from === to) return;
    const currentIndex = images.findIndex((i) => i.id === from);
    const targetIndex = images.findIndex((i) => i.id === to);
    if (currentIndex < 0 || targetIndex < 0) return;
    const next = images.slice();
    const [moved] = next.splice(currentIndex, 1);
    next.splice(targetIndex, 0, moved!);
    setImages(next);
    void patch({ orderedIds: next.map((i) => i.id) });
  }

  if (!productId) {
    return (
      <p className="rounded-md border border-dashed p-3 text-xs text-text-3">
        Guarda el producto para poder añadirle fotos. Sin fila de producto no hay
        dónde enlazarlas.
      </p>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-text-3">
          {images.length === 0
            ? "Sin fotos todavía."
            : `${images.length} foto${images.length === 1 ? "" : "s"} · arrastra para reordenar`}
        </span>
        <label className="cursor-pointer">
          <span className="sr-only">Seleccionar imágenes del producto</span>
          <input
            ref={fileRef}
            type="file"
            accept={ACCEPT}
            multiple
            className="sr-only"
            disabled={busy}
            onChange={(e) => void upload(e.target.files)}
          />
          <span className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-sm font-medium hover:bg-accent">
            <Upload className="h-3.5 w-3.5" strokeWidth={1.8} />
            {busy ? "Subiendo…" : "Agregar fotos"}
          </span>
        </label>
      </div>
      <p className="text-[11px] text-text-3">
        Las fotos mayores de {MAX_UPLOAD_SIDE} px se ajustan al subir para que la ficha PDF se genere sin errores.
      </p>
      {optimized > 0 && (
        <p role="status" className="rounded-md bg-success-tint px-2 py-1 text-[11px] text-success-text">
          {optimized} foto{optimized === 1 ? "" : "s"} optimizada{optimized === 1 ? "" : "s"} a {MAX_UPLOAD_SIDE} px.
        </p>
      )}

      {failed ? (
        <p className="rounded-md bg-subtle p-2 text-xs text-text-2">
          No se pudieron leer las fotos de este producto.{" "}
          <button
            type="button"
            className="font-medium text-brand-text underline"
            onClick={() => {
              setFailed(false);
              void refetch();
            }}
          >
            Reintentar
          </button>
        </p>
      ) : images.length > 0 ? (
        <DndContext sensors={sensors} onDragEnd={onDragEnd}>
          <ul className="flex flex-wrap gap-2">
            {images.map((image, index) => (
              <ImageTile
                key={image.id}
                image={image}
                index={index}
                alt={image.altText ?? productName}
                onZoom={() => { setFocusX(50); setFocusY(50); setZoom(image); }}
                onPrimary={() => {
                  setImages((current) => current.map((item) => ({ ...item, isPrimary: item.id === image.id })));
                  void patch({ primaryId: image.id });
                }}
                onRemove={() => void remove(image)}
                disabled={busy}
              />
            ))}
          </ul>
        </DndContext>
      ) : null}

      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}

      {zoom && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-overlay p-6"
          onClick={() => setZoom(null)}
          role="dialog"
          aria-modal="true"
          aria-label={`Foto ampliada de ${productName}`}
        >
          <figure className="max-h-full max-w-3xl overflow-auto rounded-xl border bg-card p-3 shadow-2xl" onClick={(event) => event.stopPropagation()}>
            {/* eslint-disable-next-line @next/next/no-img-element -- la sube el negocio ya comprimida y vive en MEDIA_DIR; el optimizador la recodificaría en cada petición. */}
            <img
              src={zoom.url}
              alt={zoom.altText ?? productName}
              className="mx-auto max-h-[70dvh] w-auto rounded-md object-contain"
            />
            <div className="mt-3 grid gap-3 rounded-lg border bg-subtle p-3 sm:grid-cols-[160px_1fr]">
              <div className="aspect-[4/5] overflow-hidden rounded-md bg-card">
                {/* eslint-disable-next-line @next/next/no-img-element -- preview local del encuadre que se enviará al servidor. */}
                <img src={zoom.url} alt="Vista previa del recorte para ficha" className="h-full w-full object-cover" style={{ objectPosition: `${focusX}% ${focusY}%` }} />
              </div>
              <div className="space-y-3">
                <p className="text-xs font-medium">Encuadre de ficha · 1080 × 1350</p>
                <label className="block text-xs text-text-2">Horizontal: {focusX}%
                  <input aria-label="Encuadre horizontal" type="range" min="0" max="100" value={focusX} onChange={(event) => setFocusX(Number(event.target.value))} className="mt-1 block w-full" />
                </label>
                <label className="block text-xs text-text-2">Vertical: {focusY}%
                  <input aria-label="Encuadre vertical" type="range" min="0" max="100" value={focusY} onChange={(event) => setFocusY(Number(event.target.value))} className="mt-1 block w-full" />
                </label>
                <Button size="sm" onClick={() => void saveCrop()} disabled={busy}>{busy ? "Guardando…" : "Guardar encuadre"}</Button>
              </div>
            </div>
            <figcaption className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-text-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span aria-live="polite">Foto {Math.max(zoomIndex, 0) + 1} de {images.length}</span>
                <span>{zoom.width && zoom.height ? `${zoom.width}×${zoom.height} · ` : ""}{formatKb(zoom.bytes)}</span>
              </div>
              <Button size="sm" variant="ghost" onClick={() => setZoom(null)}>
                Cerrar
              </Button>
            </figcaption>
          </figure>
          {images.length > 1 && <>
            <button type="button" aria-label="Foto anterior" onClick={(event) => { event.stopPropagation(); navigateZoom(-1); }} className="absolute left-3 top-1/2 grid h-12 w-12 -translate-y-1/2 place-items-center rounded-full border border-white/20 bg-black/65 text-white shadow-lg transition hover:bg-black/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white sm:left-6">
              <ChevronLeft className="h-7 w-7" aria-hidden />
            </button>
            <button type="button" aria-label="Foto siguiente" onClick={(event) => { event.stopPropagation(); navigateZoom(1); }} className="absolute right-3 top-1/2 grid h-12 w-12 -translate-y-1/2 place-items-center rounded-full border border-white/20 bg-black/65 text-white shadow-lg transition hover:bg-black/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white sm:right-6">
              <ChevronRight className="h-7 w-7" aria-hidden />
            </button>
          </>}
        </div>
      )}
    </div>
  );
}

function formatKb(bytes: number): string {
  return bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function ImageTile({
  image,
  index,
  alt,
  onZoom,
  onPrimary,
  onRemove,
  disabled,
}: {
  image: ProductImageDto;
  index: number;
  alt: string;
  onZoom: () => void;
  onPrimary: () => void;
  onRemove: () => void;
  disabled: boolean;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: image.id });
  const { setNodeRef: setDropRef, isOver } = useDroppable({ id: image.id });

  return (
    <li
      ref={(node) => {
        setNodeRef(node);
        setDropRef(node);
      }}
      className={cn(
        "relative w-28 rounded-md border bg-card p-1",
        isDragging && "opacity-40",
        isOver && "ring-2 ring-brand",
        image.isPrimary && "border-brand-soft bg-brand-tint"
      )}
    >
      <div
        {...listeners}
        {...attributes}
        className="cursor-grab touch-none"
        aria-label={`Mover la foto ${index + 1} de ${alt}`}
      >
        {/* El cajón se reserva con la proporción real: sin width/height el
            navegador no lo sabe y el cuadro brinca al cargar. */}
        <ImageFrame image={image} alt={alt} onZoom={onZoom} />
      </div>

      <div className="mt-1 flex items-center justify-between gap-1">
        {image.isPrimary ? (
          <Badge variant="success" className="text-[10px]">
            Principal
          </Badge>
        ) : (
          <button
            type="button"
            onClick={onPrimary}
            disabled={disabled}
            className="inline-flex items-center gap-1 rounded-sm px-1 text-[10px] text-text-3 hover:bg-accent"
            title="Marcar como principal"
          >
            <Star className="h-3 w-3" strokeWidth={1.8} />
            Portada
          </button>
        )}
        <button
          type="button"
          onClick={onRemove}
          disabled={disabled}
          className="rounded-sm p-1 text-text-3 hover:bg-accent hover:text-destructive"
          aria-label={`Quitar la foto ${index + 1} de ${alt}`}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </li>
  );
}

function ImageFrame({
  image,
  alt,
  onZoom,
}: {
  image: ProductImageDto;
  alt: string;
  onZoom: () => void;
}) {
  const [broken, setBroken] = useState(false);

  // Archivo perdido (volumen vaciado en un redeploy, restauración a medias): la
  // rejilla se queda con su hueco y dice lo que falta. Un producto sin foto no
  // puede verse como un producto roto.
  if (broken) {
    return (
      <div className="flex aspect-square w-full items-center justify-center rounded-sm bg-subtle">
        <ImageOff className="h-5 w-5 text-text-3" aria-hidden />
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={onZoom}
      className="block w-full overflow-hidden rounded-sm bg-subtle"
      style={
        image.width && image.height
          ? { aspectRatio: `${image.width} / ${image.height}` }
          : { aspectRatio: "1 / 1" }
      }
      title="Ver ampliada"
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- al reordenar la tira cambian las URLs de sitio en sitio; con el optimizador cada arrastre invalidaría su caché. */}
      <img
        src={image.url}
        alt={alt}
        width={image.width ?? undefined}
        height={image.height ?? undefined}
        loading="lazy"
        onError={() => setBroken(true)}
        className="h-full w-full object-cover"
      />
    </button>
  );
}
