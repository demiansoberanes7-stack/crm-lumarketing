"use client";

import { useId } from "react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

/**
 * Campos cuyo texto se imprime en un PDF: tope de caracteres y contador.
 *
 * Un texto guardado antes del tope se muestra completo (el navegador no recorta
 * valores existentes); solo deja de aceptar más letras y avisa cuántas sobran.
 */
export function CharCount({ id, length, max }: { id?: string; length: number; max: number }) {
  const over = length - max;
  return (
    <span
      id={id}
      data-char-count
      className={cn(
        "mt-1 block text-right text-[11px] font-normal tabular-nums",
        over > 0 ? "text-warning-text" : "text-muted-foreground"
      )}
    >
      {over > 0 ? `${length}/${max} · Pasa por ${over}; se imprime completo, pero conviene acortarlo` : `${length}/${max}`}
    </span>
  );
}

export function LimitedInput({
  limit,
  wrapperClassName,
  ...props
}: Omit<React.ComponentPropsWithRef<"input">, "value" | "maxLength"> & { value: string; limit: number; wrapperClassName?: string }) {
  const countId = useId();
  return (
    <span className={cn("block min-w-0", wrapperClassName)}>
      <Input {...props} maxLength={limit} aria-describedby={countId} />
      <CharCount id={countId} length={props.value.length} max={limit} />
    </span>
  );
}

export function LimitedTextarea({
  limit,
  wrapperClassName,
  ...props
}: Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "maxLength"> & { value: string; limit: number; wrapperClassName?: string }) {
  const countId = useId();
  return (
    <span className={cn("block min-w-0", wrapperClassName)}>
      <Textarea {...props} maxLength={limit} aria-describedby={countId} />
      <CharCount id={countId} length={props.value.length} max={limit} />
    </span>
  );
}
