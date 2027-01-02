"use client";

import { useEffect, useState } from "react";
import { DndContext, KeyboardSensor, PointerSensor, TouchSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { ImageOff, ImagePlus, X } from "lucide-react";
import { cn } from "@/lib/utils";

/** Rejilla de fotos: mismas medidas en el alta y en la edición. */
export const PHOTO_GRID = "grid grid-cols-[repeat(auto-fill,minmax(104px,1fr))] gap-3 sm:grid-cols-[repeat(auto-fill,minmax(132px,1fr))]";

const ACCEPT = ".jpg,.jpeg,.png,.webp,.gif,image/jpeg,image/png,image/webp,image/gif";

/** Con el dedo hay que mantener presionada la foto: así la pantalla se puede deslizar encima de ellas. */
export function usePhotoSensors() {
  return useSensors(
    useSensor(PointerSensorMouse, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
    useSensor(KeyboardSensor)
  );
}

/** El toque lo atiende `TouchSensor`; si no, los dos competirían por el mismo gesto. */
class PointerSensorMouse extends PointerSensor {
  static activators = [{
    eventName: "onPointerDown" as const,
    handler: ({ nativeEvent: event }: { nativeEvent: PointerEvent }) => event.pointerType !== "touch" && event.isPrimary && event.button === 0,
  }];
}

/** Cuadro punteado «Agregar». El nombre completo queda para el lector de pantalla. */
export function AddPhotoTile({ busy, disabled, onFiles }: { busy?: boolean; disabled?: boolean; onFiles: (files: File[]) => void }) {
  return (
    <label className={cn("relative grid aspect-square place-items-center rounded-xl border-2 border-dashed border-border-strong text-text-2 transition-colors focus-within:border-brand", disabled ? "opacity-50" : "cursor-pointer hover:border-brand hover:text-foreground")}>
      <input
        type="file"
        accept={ACCEPT}
        multiple
        aria-label="Agregar fotos"
        disabled={disabled}
        className="sr-only"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          if (files.length) onFiles(files);
        }}
      />
      <span className="flex flex-col items-center gap-1.5 text-sm">
        <ImagePlus className="h-7 w-7" strokeWidth={1.7} aria-hidden />
        {busy ? "Subiendo…" : "Agregar"}
      </span>
    </label>
  );
}

/** Fotos elegidas que todavía no se suben: se ven, se ordenan y se quitan antes de guardar. */
export function PendingPhotos({ files, max, saved = 0, onChange, addTile = true }: {
  files: File[];
  max: number;
  /** Las que ya están guardadas en la ficha. */
  saved?: number;
  onChange: (files: File[]) => void;
  addTile?: boolean;
}) {
  const [notice, setNotice] = useState("");
  const sensors = usePhotoSensors();
  const room = Math.max(0, max - saved);

  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    const next = files.slice();
    const [moved] = next.splice(Number(active.id), 1);
    next.splice(Number(over.id), 0, moved!);
    onChange(next);
  }

  return (
    <div className="space-y-2">
      <DndContext sensors={sensors} onDragEnd={onDragEnd}>
        <ul className={PHOTO_GRID}>
          {files.map((file, index) => (
            <PendingTile key={`${index}-${file.name}-${file.size}`} file={file} index={index} cover={saved === 0 && index === 0} onRemove={() => { setNotice(""); onChange(files.filter((_, at) => at !== index)); }} />
          ))}
          {addTile && files.length < room && (
            <li>
              <AddPhotoTile onFiles={(added) => {
                const next = [...files, ...added];
                setNotice(next.length > room ? `Solo caben ${max} fotos: ${next.length - room} no se agregaron.` : "");
                onChange(next.slice(0, room));
              }} />
            </li>
          )}
        </ul>
      </DndContext>
      {addTile && <p className="text-sm text-text-2">{files.length}/{max} fotos.{files.length > 1 ? " Arrastra para reordenar." : ""}</p>}
      {notice && <p role="status" className="text-sm text-warning-text">{notice}</p>}
    </div>
  );
}

function PendingTile({ file, index, cover, onRemove }: { file: File; index: number; cover: boolean; onRemove: () => void }) {
  const id = String(index);
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id });
  const { setNodeRef: setDropRef, isOver } = useDroppable({ id });
  const [url, setUrl] = useState("");
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    const next = URL.createObjectURL(file);
    setUrl(next);
    setBroken(false);
    return () => URL.revokeObjectURL(next);
  }, [file]);

  return (
    <li ref={setDropRef} className={cn("relative min-w-0 rounded-xl", isOver && !isDragging && "ring-2 ring-brand")}>
      <div
        ref={setNodeRef}
        {...listeners}
        {...attributes}
        aria-label={`Mover ${file.name}`}
        style={transform ? { transform: `translate(${transform.x}px, ${transform.y}px)` } : undefined}
        data-lifted={isDragging || undefined}
        className={cn("grid aspect-square cursor-grab select-none place-items-center overflow-hidden rounded-xl border bg-subtle [-webkit-touch-callout:none]", isDragging && "relative z-10 cursor-grabbing opacity-80 shadow-xl")}
      >
        {broken || !url
          ? <ImageOff className="h-6 w-6 text-text-3" aria-hidden />
          // eslint-disable-next-line @next/next/no-img-element -- archivo local todavía sin subir.
          : <img src={url} alt="" draggable={false} onError={() => setBroken(true)} className="pointer-events-none h-full w-full object-cover" />}
      </div>
      {cover && <span className="pointer-events-none absolute left-1.5 top-1.5 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-semibold text-white">Portada</span>}
      <button type="button" aria-label={`Quitar ${file.name}`} onClick={onRemove} className="absolute right-0 top-0 grid h-10 w-10 place-items-center">
        <span className="grid h-7 w-7 place-items-center rounded-full bg-black/70 text-white"><X className="h-4 w-4" aria-hidden /></span>
      </button>
      <p className="mt-1 truncate text-[11px] text-text-3">{file.name}</p>
    </li>
  );
}
