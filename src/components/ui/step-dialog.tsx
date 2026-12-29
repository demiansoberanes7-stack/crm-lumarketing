"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type Step = {
  /** Lo que se pregunta en este paso, en una frase. */
  title: string;
  hint?: ReactNode;
  /** Qué falta para poder avanzar; `null` si el paso está completo. */
  check?: () => string | null;
  content: ReactNode;
};

/**
 * Captura guiada: una pregunta a la vez, con el avance a la vista. No deja pasar
 * de paso sin lo indispensable y dice qué falta en lugar de apagar el botón.
 *
 * Todos los pasos quedan montados: al volver atrás no se pierde lo escrito.
 */
export function StepDialog({ title, steps, submitLabel = "Guardar", busy, error, onSubmit, onClose, onBack }: {
  title: string;
  steps: Step[];
  submitLabel?: string;
  busy: boolean;
  /** Lo que contestó el servidor si no se pudo guardar. */
  error: string;
  onSubmit: () => void;
  onClose: () => void;
  /** Desde el primer paso, regresa a elegir qué registrar. */
  onBack?: () => void;
}) {
  const titleId = useId();
  const panel = useRef<HTMLFormElement>(null);
  const sections = useRef<Array<HTMLElement | null>>([]);
  const [index, setIndex] = useState(0);
  const [missing, setMissing] = useState("");
  const last = index === steps.length - 1;
  const close = useRef(onClose);
  close.current = onClose;

  // Con teclado físico el cursor cae en el primer campo; en el teléfono no, para
  // que el teclado no tape la pregunta antes de leerla.
  useEffect(() => {
    const section = sections.current[index];
    const field = window.matchMedia("(pointer: fine)").matches ? section?.querySelector<HTMLElement>("input, select, textarea") : null;
    (field ?? section ?? panel.current)?.focus({ preventScroll: true });
    section?.parentElement?.scrollTo({ top: 0 });
  }, [index]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && !event.defaultPrevented) close.current(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Un aviso nuevo (un archivo que no sirve, el servidor) no queda tapado por el de «te falta».
  useEffect(() => { if (error) setMissing(""); }, [error]);

  function advance(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const problem = steps[index]?.check?.() ?? null;
    setMissing(problem ?? "");
    if (problem) return;
    if (last) onSubmit();
    else setIndex(index + 1);
  }

  function back() {
    setMissing("");
    if (index > 0) setIndex(index - 1);
    else (onBack ?? onClose)();
  }

  // Al completar lo que faltaba, el aviso se quita solo.
  const problem = (missing && steps[index]?.check?.()) || error;
  return (
    <div className="sheet-overlay fixed inset-0 z-50 flex items-end justify-center bg-overlay sm:items-center sm:p-4">
      <form
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        noValidate
        onSubmit={advance}
        data-step-dialog
        className="sheet sheet-flush flex max-h-[92dvh] w-full max-w-md flex-col rounded-t-2xl border bg-card shadow-xl outline-none sm:rounded-2xl"
      >
        <div className="sheet-head border-b px-4 py-4 sm:px-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 id={titleId} className="font-semibold">{title}</h3>
              <p className="mt-0.5 text-sm text-text-2">Paso {index + 1} de {steps.length}</p>
            </div>
            <button type="button" aria-label="Cerrar" onClick={onClose} className="-mr-2 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-text-2 hover:bg-accent">
              <X className="h-5 w-5" aria-hidden />
            </button>
          </div>
          <div aria-hidden className="mt-3 flex gap-1.5">
            {steps.map((step, at) => <span key={step.title} className={cn("h-1.5 flex-1 rounded-full transition-colors", at <= index ? "bg-brand" : "bg-accent")} />)}
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
          {steps.map((step, at) => (
            <section key={step.title} ref={(node) => { sections.current[at] = node; }} hidden={at !== index} tabIndex={-1} aria-label={step.title} className="outline-none">
              <h4 className="text-lg font-semibold leading-snug">{step.title}</h4>
              {step.hint && <p className="mt-1 break-words text-sm text-text-2">{step.hint}</p>}
              <div className="mt-4 space-y-4">{step.content}</div>
            </section>
          ))}
        </div>
        <div className="sheet-foot space-y-3 border-t px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3 sm:px-5">
          {problem && <p role="alert" className="rounded-md border border-danger-soft bg-danger-tint p-3 text-sm text-danger-text">{problem}</p>}
          <div className="flex gap-2">
            <Button type="button" variant="outline" className="h-11 flex-1" disabled={busy} onClick={back}>{index > 0 || onBack ? "Atrás" : "Cancelar"}</Button>
            <Button type="submit" className="h-11 flex-[2]" disabled={busy}>{busy ? "Guardando…" : last ? submitLabel : "Siguiente"}</Button>
          </div>
        </div>
      </form>
    </div>
  );
}
