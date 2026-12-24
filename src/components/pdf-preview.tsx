"use client";
import { useEffect, useState } from "react";
import { Download, ExternalLink, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PdfPages } from "./pdf-pages";

/**
 * Celulares y tabletas: su navegador muestra un PDF incrustado a tamaño real
 * (cortado a los lados en iPhone) o no lo muestra. Ahí las hojas se dibujan al
 * ancho de la pantalla; en computadora se conserva el visor del navegador.
 */
const FIT_PAGES_QUERY = "(pointer: coarse), (max-width: 639px)";

/**
 * Vista previa del PDF dentro de la app. El archivo se baja como blob y se
 * sirve al iframe por objectURL, así que funciona aunque la ruta responda con
 * `Content-Disposition: attachment` (igual que en las cotizaciones).
 */
export function PdfPreview({
  url,
  filename,
  onClose,
}: {
  url: string;
  filename: string;
  onClose: () => void;
}) {
  const [src, setSrc] = useState("");
  const [file, setFile] = useState<Blob | null>(null);
  const [fitPages, setFitPages] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let objectUrl = "";
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(url);
        if (!res.ok || !res.headers.get("content-type")?.includes("application/pdf")) {
          throw new Error("No se pudo cargar el PDF");
        }
        const blob = await res.blob();
        objectUrl = URL.createObjectURL(blob);
        if (cancelled) {
          URL.revokeObjectURL(objectUrl);
          return;
        }
        setFitPages(window.matchMedia(FIT_PAGES_QUERY).matches);
        setFile(blob);
        setSrc(objectUrl);
      } catch (e) {
        setError(e instanceof Error ? e.message : "No se pudo cargar el PDF");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [url]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const downloadUrl = `${url}${url.includes("?") ? "&" : "?"}download=1`;

  return (
    // stopPropagation: el modal puede vivir dentro de una fila/clickable y los
    // clics sobre él no deben navegar ni seleccionar el elemento de atrás.
    <div
      className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-overlay p-4 sm:items-center"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Vista previa de ${filename}`}
        className="my-auto flex h-[90dvh] w-full max-w-4xl flex-col overflow-hidden rounded-lg border bg-card pb-[env(safe-area-inset-bottom)] shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b px-3 py-2.5 sm:px-4">
          <span className="line-clamp-2 min-w-0 flex-1 break-words text-sm font-semibold">{filename}</span>
          <a
            className="shrink-0 rounded border p-2 text-sm hover:bg-accent sm:px-3 sm:py-1.5"
            href={downloadUrl}
            download={filename}
            aria-label="Descargar"
          >
            <Download className="inline h-4 w-4 sm:mr-1.5 sm:h-3.5 sm:w-3.5" aria-hidden />
            <span className="hidden sm:inline">Descargar</span>
          </a>
          <a
            className="shrink-0 rounded border p-2 text-sm hover:bg-accent sm:px-3 sm:py-1.5"
            href={url}
            target="_blank"
            rel="noreferrer"
            aria-label="Pestaña nueva"
          >
            <ExternalLink className="inline h-4 w-4 sm:mr-1.5 sm:h-3.5 sm:w-3.5" aria-hidden />
            <span className="hidden sm:inline">Pestaña nueva</span>
          </a>
          <Button variant="ghost" size="icon" className="shrink-0" aria-label="Cerrar vista previa" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </div>
        <div className="min-h-0 flex-1 bg-muted">
          {error ? (
            <p role="alert" className="p-6 text-sm text-destructive">
              {error}
            </p>
          ) : loading ? (
            <p role="status" className="p-6 text-sm text-muted-foreground">
              Cargando PDF…
            </p>
          ) : fitPages && file ? (
            // Si no se pudieran dibujar, queda el visor del navegador.
            <PdfPages file={file} onError={() => setFitPages(false)} />
          ) : (
            <iframe
              src={src}
              title={`Vista previa de ${filename}`}
              className="h-full w-full border-0"
            />
          )}
        </div>
      </div>
    </div>
  );
}
