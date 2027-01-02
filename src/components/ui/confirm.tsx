"use client";

import { SlideToConfirm } from "@/components/effects/parts";
import { useEffectsOn } from "@/components/effects/context";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, HelpCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type ConfirmOptions = {
  /** La pregunta, con el nombre de lo afectado: «¿Eliminar a Ana López?». */
  title: string;
  /** Qué se pierde y qué se conserva. */
  description?: string;
  /** El verbo de la acción, nunca «Aceptar». */
  confirmLabel: string;
  cancelLabel?: string;
  /** `danger` = no se puede deshacer o corta un servicio. */
  tone?: "danger" | "default";
  /** Solo informa: un botón y ninguna decisión. */
  noticeOnly?: boolean;
  /** Se pierde mucho de una vez: en el teléfono se confirma deslizando, no de un toque. */
  slide?: boolean;
};

type Pending = ConfirmOptions & { resolve: (accepted: boolean) => void };

let present: ((pending: Pending) => void) | null = null;

/**
 * Pide confirmación con la ventana del CRM y no con la del navegador, que no
 * distingue borrar de archivar ni permite nombrar el botón.
 *
 * `if (!(await confirmAction({ … }))) return;`
 */
export function confirmAction(options: ConfirmOptions): Promise<boolean> {
  if (!present) {
    // Fuera del cascarón (páginas públicas) no hay quien la dibuje.
    return Promise.resolve(window.confirm([options.title, options.description].filter(Boolean).join("\n\n")));
  }
  const show = present;
  return new Promise((resolve) => show({ ...options, resolve }));
}

/** Un fallo que la persona debe ver aunque la lista ya no lo pueda mostrar. */
export async function showProblem(title: string, description?: string): Promise<void> {
  if (!present) {
    window.alert([title, description].filter(Boolean).join("\n\n"));
    return;
  }
  await confirmAction({ title, description, confirmLabel: "Entendido", noticeOnly: true });
}

/** Único dibujante de confirmaciones; lo monta el cascarón de la app. */
export function ConfirmHost() {
  const [pending, setPending] = useState<Pending | null>(null);
  const effects = useEffectsOn();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    present = (next) =>
      setPending((current) => {
        current?.resolve(false);
        return next;
      });
    return () => {
      present = null;
    };
  }, []);

  useEffect(() => {
    if (!pending) return;
    const opener = document.activeElement as HTMLElement | null;
    // En lo que no se deshace, Enter no debe bastar para borrar.
    (pending.tone === "danger" ? cancelRef : confirmRef).current?.focus();
    // En captura y sin propagar: la ventana de abajo también escucha Escape y
    // se cerraba junto con la confirmación.
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        pending.resolve(false);
        setPending(null);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      if (opener?.isConnected) opener.focus();
    };
  }, [pending]);

  if (!pending) return null;
  const danger = pending.tone === "danger";
  const Icon = danger || pending.noticeOnly ? AlertTriangle : HelpCircle;
  const slide = pending.slide && effects && window.matchMedia("(pointer: coarse)").matches;
  const answer = (accepted: boolean) => {
    pending.resolve(accepted);
    setPending(null);
  };

  return createPortal(
    <div
      className="sheet-overlay fixed inset-0 z-[90] flex items-center justify-center bg-overlay p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) answer(false);
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby={pending.description ? "confirm-description" : undefined}
        className="sheet w-full max-w-md rounded-xl border bg-popover p-5 shadow-pop max-md:!pt-5"
      >
        <div className="flex items-start gap-3">
          <span
            className={cn(
              "grid h-10 w-10 shrink-0 place-items-center rounded-full",
              danger ? "bg-danger-tint text-danger-text" : "bg-brand-tint text-brand-text"
            )}
          >
            <Icon className="h-5 w-5" strokeWidth={1.8} aria-hidden />
          </span>
          <div className="min-w-0 flex-1 pt-0.5">
            <h2 id="confirm-title" className="text-base font-semibold leading-snug [overflow-wrap:anywhere]">
              {pending.title}
            </h2>
            {pending.description ? (
              <p id="confirm-description" className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-text-2">
                {pending.description}
              </p>
            ) : null}
          </div>
        </div>
        <div className="mt-5 flex flex-wrap justify-end gap-2 max-sm:[&>button]:min-h-11 max-sm:[&>button]:flex-1">
          {pending.noticeOnly ? null : (
            <Button ref={cancelRef} type="button" variant="outline" onClick={() => answer(false)}>
              {pending.cancelLabel ?? "Cancelar"}
            </Button>
          )}
          {(() => {
            const accept = (
              <Button ref={confirmRef} data-confirm-accept type="button" variant={danger ? "destructive" : "default"} onClick={() => answer(true)}>
                {pending.confirmLabel}
              </Button>
            );
            return slide ? <div className="order-first flex w-full max-sm:[&>button]:min-h-11 [&>button]:flex-1"><SlideToConfirm label={pending.confirmLabel} onConfirm={() => answer(true)} fallback={accept} /></div> : accept;
          })()}
        </div>
      </div>
    </div>,
    document.body
  );
}
