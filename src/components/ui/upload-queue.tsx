"use client";

import { toast } from "@/components/effects/signals";
import { useCallback, useEffect, useRef, useState } from "react";
import { RotateCw, X } from "lucide-react";
import { UploadError } from "@/lib/upload";

export type UploadItem = { id: number; name: string; status: "waiting" | "sending" | "failed"; progress: number; error: string; canRetry: boolean };
type Job = (options: { signal: AbortSignal; onProgress: (fraction: number) => void }) => Promise<void>;

/**
 * Fila de cargas: avance, cancelar y reintentar por archivo. Uno que falla no
 * detiene a los demás. `parallel` limita cuántas salen a la vez.
 */
export function useUploadQueue(parallel = 1) {
  const [items, setItems] = useState<UploadItem[]>([]);
  const jobs = useRef(new Map<number, { run: Job; name: string; abort: AbortController }>());
  const waiting = useRef<number[]>([]);
  const active = useRef(0);
  const nextId = useRef(1);

  const change = useCallback((id: number, patch: Partial<UploadItem>) => setItems((current) => current.map((item) => item.id === id ? { ...item, ...patch } : item)), []);
  const drop = useCallback((id: number) => { jobs.current.delete(id); setItems((current) => current.filter((item) => item.id !== id)); }, []);

  const pump = useCallback(() => {
    while (active.current < parallel && waiting.current.length) {
      const id = waiting.current.shift()!;
      const job = jobs.current.get(id);
      if (!job) continue;
      active.current += 1;
      change(id, { status: "sending", progress: 0, error: "" });
      job.run({ signal: job.abort.signal, onProgress: (progress) => change(id, { progress }) })
        .then(() => { drop(id); toast(`${job.name} se subió`); }, (cause: unknown) => {
          if (cause instanceof UploadError && cause.kind === "cancelled") return drop(id);
          change(id, { status: "failed", error: cause instanceof Error ? cause.message : "No se pudo subir.", canRetry: !(cause instanceof UploadError) || cause.kind === "retry" });
        })
        .finally(() => { active.current -= 1; pump(); });
    }
  }, [parallel, change, drop]);

  const add = useCallback((name: string, run: Job) => {
    const id = nextId.current++;
    jobs.current.set(id, { run, name, abort: new AbortController() });
    waiting.current.push(id);
    setItems((current) => [...current, { id, name, status: "waiting", progress: 0, error: "", canRetry: false }]);
    pump();
  }, [pump]);

  const cancel = useCallback((id: number) => {
    jobs.current.get(id)?.abort.abort();
    // El que está en camino se quita solo cuando la petición termina de cortarse.
    waiting.current = waiting.current.filter((item) => item !== id);
    setItems((current) => current.filter((item) => item.id !== id || item.status === "sending"));
  }, []);

  const retry = useCallback((id: number) => {
    const job = jobs.current.get(id);
    if (!job) return;
    job.abort = new AbortController();
    waiting.current.push(id);
    change(id, { status: "waiting", error: "" });
    pump();
  }, [change, pump]);

  const busy = items.some((item) => item.status !== "failed");
  // Cerrar la pestaña a media carga perdería el archivo sin avisar.
  useEffect(() => {
    if (!busy) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);

  return { items, busy, add, cancel, retry };
}

export function UploadQueue({ items, onCancel, onRetry }: { items: UploadItem[]; onCancel: (id: number) => void; onRetry: (id: number) => void }) {
  if (items.length === 0) return null;
  return (
    <ul aria-label="Archivos por subir" className="divide-y rounded-lg border bg-card">
      {items.map((item) => {
        const percent = Math.round(item.progress * 100);
        const text = item.status === "waiting" ? "En espera" : item.status === "failed" ? item.error : percent < 100 ? `${percent}%` : "Guardando…";
        return (
          <li key={item.id} className="flex items-center gap-2 py-1 pl-3 pr-1">
            <div className="min-w-0 flex-1 py-1.5">
              <div className="flex justify-between gap-3 text-sm">
                <span className="truncate">{item.name}</span>
                {item.status !== "failed" && <span className="shrink-0 tabular-nums text-text-3">{text}</span>}
              </div>
              {item.status === "failed"
                ? <p role="alert" className="text-xs text-danger-text">{text}</p>
                : <progress aria-label={`Avance de ${item.name}`} value={percent} max={100} className="mt-1 block h-1.5 w-full accent-[var(--accent)]" />}
            </div>
            {item.status === "failed" && item.canRetry && (
              <button type="button" onClick={() => onRetry(item.id)} aria-label={`Reintentar ${item.name}`} className="grid h-11 w-11 shrink-0 place-items-center rounded-md hover:bg-accent"><RotateCw className="h-4 w-4" /></button>
            )}
            <button type="button" onClick={() => onCancel(item.id)} aria-label={`${item.status === "failed" ? "Quitar" : "Cancelar"} ${item.name}`} className="grid h-11 w-11 shrink-0 place-items-center rounded-md hover:bg-accent"><X className="h-4 w-4" /></button>
          </li>
        );
      })}
    </ul>
  );
}
