import React, { useEffect, useState } from 'react';
import { Building2, ChevronLeft, ChevronRight, Maximize2, Trash2, X } from 'lucide-react';

export interface PropertyGalleryProps {
  images: string[];
  title: string;
  photos?: Array<{ id: string; url: string }>;
  onDeletePhoto?: (photoId: string) => Promise<void>;
  canDelete?: boolean;
}

export const PropertyGallery: React.FC<PropertyGalleryProps> = ({
  images,
  title,
  photos,
  onDeletePhoto,
  canDelete = false,
}) => {
  const gallery = (photos ?? images.map((url, index) => ({ id: `legacy-${index}`, url }))).slice(0, 4);
  const [activeIndex, setActiveIndex] = useState(0);
  const [failed, setFailed] = useState<Record<number, boolean>>({});
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    setActiveIndex((current) => Math.min(current, Math.max(0, gallery.length - 1)));
  }, [gallery.length]);

  useEffect(() => {
    if (!expanded) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setExpanded(false);
      if (event.key === 'ArrowLeft') {
        setActiveIndex((prev) => (prev - 1 + gallery.length) % gallery.length);
      }
      if (event.key === 'ArrowRight') {
        setActiveIndex((prev) => (prev + 1) % gallery.length);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [expanded, gallery.length]);

  if (gallery.length === 0) {
    return (
      <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-3 rounded-xl border border-border bg-subtle text-text-3 sm:aspect-[16/10]">
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-border bg-card shadow-xs">
          <Building2 className="h-7 w-7" aria-hidden="true" />
        </span>
        <span className="text-sm font-semibold text-text-2">Sin fotografías disponibles</span>
        <span className="text-xs text-text-3">Agrega imágenes para mostrar la propiedad.</span>
      </div>
    );
  }

  const current = gallery[activeIndex] ?? gallery[0]!;

  const remove = async (photoId: string) => {
    if (!onDeletePhoto || !window.confirm('¿Eliminar esta fotografía? Esta acción no se puede deshacer.')) return;
    setDeletingId(photoId);
    try {
      await onDeletePhoto(photoId);
    } finally {
      setDeletingId(null);
    }
  };

  const previous = () => setActiveIndex((prev) => (prev - 1 + gallery.length) % gallery.length);
  const next = () => setActiveIndex((prev) => (prev + 1) % gallery.length);

  return (
    <div className="space-y-3">
      <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl border border-border bg-subtle sm:aspect-[16/10]">
        {!failed[activeIndex] ? (
          <button
            type="button"
            onClick={() => setExpanded(true)}
            aria-label={`Ampliar fotografía ${activeIndex + 1} de ${title}`}
            className="h-full w-full cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <img
              src={current.url}
              alt={`${title} - Fotografía ${activeIndex + 1}`}
              referrerPolicy="no-referrer"
              onError={() => setFailed((prev) => ({ ...prev, [activeIndex]: true }))}
              className="h-full w-full object-contain"
            />
          </button>
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-3 text-text-3">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-border bg-card shadow-xs">
              <Building2 className="h-7 w-7" aria-hidden="true" />
            </span>
            <span className="max-w-xs truncate text-sm font-medium text-text-2">{title}</span>
            <span className="text-xs">No se pudo cargar esta fotografía.</span>
          </div>
        )}

        {gallery.length > 1 && (
          <>
            <button
              type="button"
              aria-label="Fotografía anterior"
              onClick={previous}
              className="absolute left-3 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-border-strong bg-card text-foreground shadow-sm transition-colors hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Siguiente fotografía"
              onClick={next}
              className="absolute right-3 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-border-strong bg-card text-foreground shadow-sm transition-colors hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ChevronRight className="h-5 w-5" aria-hidden="true" />
            </button>
          </>
        )}

        {!failed[activeIndex] && (
          <button
            type="button"
            onClick={() => setExpanded(true)}
            aria-label="Ampliar galería"
            className="absolute right-3 top-3 flex h-9 items-center gap-1.5 rounded-lg border border-border-strong bg-card px-2.5 text-xs font-semibold text-text-2 shadow-sm transition-colors hover:bg-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Maximize2 className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">Ampliar</span>
          </button>
        )}

        {canDelete && onDeletePhoto && !current.id.startsWith('legacy-') && (
          <button
            type="button"
            disabled={deletingId === current.id}
            onClick={() => void remove(current.id)}
            className="absolute left-3 top-3 inline-flex h-9 items-center gap-1.5 rounded-lg border border-danger bg-danger px-3 text-xs font-semibold text-destructive-foreground shadow-sm hover:bg-danger-text disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            {deletingId === current.id ? 'Eliminando…' : 'Eliminar'}
          </button>
        )}

        <div className="absolute bottom-3 right-3 rounded-lg border border-border-strong bg-card px-2.5 py-1 text-xs font-semibold text-foreground tabular-nums shadow-sm">
          {activeIndex + 1} / {gallery.length}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-2.5">
        {gallery.map((photo, idx) => (
          <button
            key={photo.id}
            type="button"
            aria-label={`Seleccionar foto ${idx + 1}`}
            aria-pressed={activeIndex === idx}
            onClick={() => setActiveIndex(idx)}
            className={`relative aspect-[4/3] overflow-hidden rounded-lg border-2 bg-subtle transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card ${
              activeIndex === idx
                ? 'border-primary ring-2 ring-primary-soft'
                : 'border-transparent opacity-65 hover:opacity-100'
            }`}
          >
            {!failed[idx] ? (
              <img
                src={photo.url}
                alt={`Miniatura ${idx + 1} de ${title}`}
                referrerPolicy="no-referrer"
                loading="lazy"
                onError={() => setFailed((prev) => ({ ...prev, [idx]: true }))}
                className="h-full w-full object-cover"
              />
            ) : (
              <span className="flex h-full w-full items-center justify-center bg-panel text-text-3">
                <Building2 className="h-4 w-4" aria-hidden="true" />
              </span>
            )}
          </button>
        ))}
      </div>

      {expanded && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Galería ampliada de ${title}`}
          className="fixed inset-0 z-[70] flex items-center justify-center bg-overlay p-4 backdrop-blur-sm sm:p-8"
          onClick={() => setExpanded(false)}
        >
          <div
            className="relative flex h-full w-full max-w-6xl flex-col items-center justify-center gap-4"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="absolute right-0 top-0 z-10 flex items-center gap-2">
              <span className="rounded-lg border border-border-strong bg-card px-3 py-2 text-xs font-semibold text-foreground tabular-nums shadow-sm">
                {activeIndex + 1} / {gallery.length}
              </span>
              <button
                type="button"
                autoFocus
                onClick={() => setExpanded(false)}
                aria-label="Cerrar galería ampliada"
                className="flex h-10 w-10 items-center justify-center rounded-lg border border-border-strong bg-card text-foreground shadow-sm transition-colors hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {!failed[activeIndex] ? (
              <img
                src={current.url}
                alt={`${title} - Fotografía ampliada ${activeIndex + 1}`}
                referrerPolicy="no-referrer"
                className="max-h-[calc(100vh_-_8rem)] max-w-full rounded-lg object-contain shadow-pop"
              />
            ) : (
              <div className="flex max-w-sm flex-col items-center gap-3 rounded-xl border border-border-strong bg-card p-8 text-center text-text-3 shadow-pop">
                <Building2 className="h-10 w-10" aria-hidden="true" />
                <p className="text-sm font-semibold text-foreground">No se pudo cargar la imagen</p>
              </div>
            )}

            {gallery.length > 1 && (
              <>
                <button
                  type="button"
                  aria-label="Fotografía anterior"
                  onClick={previous}
                  className="absolute left-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-border-strong bg-card text-foreground shadow-md transition-colors hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:left-2"
                >
                  <ChevronLeft className="h-6 w-6" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label="Siguiente fotografía"
                  onClick={next}
                  className="absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-border-strong bg-card text-foreground shadow-md transition-colors hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:right-2"
                >
                  <ChevronRight className="h-6 w-6" aria-hidden="true" />
                </button>
              </>
            )}

            <p className="max-w-xl truncate text-sm font-medium text-overlay-foreground drop-shadow-sm">{title}</p>
          </div>
        </div>
      )}
    </div>
  );
};
