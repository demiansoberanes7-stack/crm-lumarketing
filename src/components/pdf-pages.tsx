"use client";
import { useEffect, useRef, useState } from "react";

/** Más allá de esto un canvas grande agota la memoria de Safari en iPhone. */
const MAX_PIXEL_RATIO = 3;
const MANY_PAGES = 10;

/** Dibuja todas las hojas de un PDF al ancho del contenedor, una bajo otra. */
export function PdfPages({ file, onError }: { file: Blob; onError: () => void }) {
  const container = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(true);
  const reportError = useRef(onError);
  reportError.current = onError;

  useEffect(() => {
    const root = container.current;
    if (!root) return;
    let cancelled = false;
    let worker: Worker | null = null;
    void (async () => {
      try {
        // Pesa cerca de 1 MB: solo se baja al abrir una vista previa.
        const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
        const data = await file.arrayBuffer();
        if (cancelled) return;
        worker = new Worker(new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url), { type: "module" });
        // Sin esto, un worker que no arranca dejaría "Cargando" para siempre.
        worker.onerror = () => {
          if (!cancelled) reportError.current();
        };
        const pdf = await pdfjs.getDocument({ data, worker: pdfjs.PDFWorker.create({ port: worker }) }).promise;
        const ratio = pdf.numPages > MANY_PAGES ? 2 : Math.min(Math.max(window.devicePixelRatio, 2), MAX_PIXEL_RATIO);
        for (let number = 1; number <= pdf.numPages && !cancelled; number++) {
          const page = await pdf.getPage(number);
          const natural = page.getViewport({ scale: 1 });
          const viewport = page.getViewport({ scale: (root.clientWidth / natural.width) * ratio });
          const canvas = document.createElement("canvas");
          canvas.width = Math.floor(viewport.width);
          canvas.height = Math.floor(viewport.height);
          // Ancho en CSS relativo: al girar el teléfono la hoja se reajusta.
          canvas.className = "block h-auto w-full bg-white shadow-sm";
          canvas.setAttribute("role", "img");
          canvas.setAttribute("aria-label", `Página ${number} de ${pdf.numPages}`);
          await page.render({ canvas, viewport }).promise;
          if (cancelled) return;
          root.append(canvas);
          setLoading(false);
        }
      } catch {
        if (!cancelled) reportError.current();
      }
    })();
    return () => {
      cancelled = true;
      worker?.terminate();
      root.replaceChildren();
    };
  }, [file]);

  return (
    <div className="h-full overflow-y-auto overscroll-contain">
      {loading && (
        <p role="status" className="p-6 text-sm text-muted-foreground">
          Cargando PDF…
        </p>
      )}
      <div ref={container} className="space-y-2" />
    </div>
  );
}
