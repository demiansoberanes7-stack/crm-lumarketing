"use client";

import { useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { caretAfterFormat, formatNumberText, isNumericText, toPlainNumber } from "@/lib/number-input";

// En el servidor `useLayoutEffect` solo avisa que no corre.
const useBrowserLayoutEffect = typeof window === "undefined" ? () => {} : useLayoutEffect;

type NumberInputProps = Omit<React.ComponentPropsWithRef<"input">, "value" | "onChange" | "type" | "inputMode" | "step" | "min" | "max"> & {
  /** Con o sin comas; un número también sirve. */
  value: string | number;
  /** Recibe el número limpio («1200000.50»), listo para `Number()`. */
  onValueChange: (value: string) => void;
  decimals?: number;
  /** Completa los centavos al salir del campo. Por defecto, si es de 2 decimales. */
  pad?: boolean;
  min?: number;
  max?: number;
  /** Deja pasar sin formato lo que no sea un número («180 m2»). */
  allowText?: boolean;
};

/**
 * Campo para montos y cantidades escritos a mano: pone las comas de los miles
 * mientras se escribe. No es para teléfonos, códigos, años ni porcentajes.
 */
export function NumberInput({ value, onValueChange, decimals = 2, pad = decimals === 2, min, max, allowText = false, ref, onBlur, onKeyDown, ...props }: NumberInputProps) {
  const input = useRef<HTMLInputElement>(null);
  const caret = useRef<number | null>(null);
  // Objeto, no texto: teclear algo inválido también repinta y devuelve el cursor a su lugar.
  const [typed, setTyped] = useState<{ text: string } | null>(null);
  const draft = typed?.text ?? null;
  useImperativeHandle(ref, () => input.current!);

  const options = { decimals, negative: min === undefined || min < 0 };
  const isText = (text: string) => allowText && !isNumericText(text);
  const format = (text: string, padded: boolean) => isText(text) ? text : formatNumberText(text, { ...options, pad: padded });
  const plain = (text: string) => isText(text) ? text : toPlainNumber(text, options);

  const stored = String(value);
  // Lo tecleado manda mientras valga lo mismo que lo guardado: así «12.» no
  // pierde el punto en un formulario que guarda números.
  const same = draft !== null && (plain(draft) === plain(stored) || Number(plain(draft)) === Number(plain(stored)));
  const shown = same ? draft : format(stored, pad);

  useBrowserLayoutEffect(() => {
    if (caret.current === null || document.activeElement !== input.current) return;
    input.current?.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  });

  // Sustituye a los límites que `type="number"` revisaba al enviar.
  const amount = plain(stored);
  const problem = amount === "" || !Number.isFinite(Number(amount)) ? ""
    : min !== undefined && Number(amount) < min ? `Escribe un número de ${format(String(min), false)} en adelante.`
      : max !== undefined && Number(amount) > max ? `Escribe un número de hasta ${format(String(max), false)}.` : "";
  useBrowserLayoutEffect(() => { input.current?.setCustomValidity(problem); }, [problem]);

  return (
    <Input
      autoComplete="off"
      {...props}
      ref={input}
      type="text"
      inputMode={allowText || options.negative && min !== undefined ? undefined : decimals > 0 ? "decimal" : "numeric"}
      value={shown}
      onChange={(event) => {
        const raw = event.target.value;
        const next = format(raw, false);
        caret.current = isText(raw) ? null : caretAfterFormat(raw, event.target.selectionStart ?? raw.length, next, options);
        setTyped({ text: next });
        onValueChange(plain(raw));
      }}
      onKeyDown={(event) => {
        // «Suprimir» frente a una coma borra el dígito que sigue, no la coma.
        const field = event.currentTarget;
        const at = field.selectionStart;
        if (event.key === "Delete" && at !== null && at === field.selectionEnd && shown[at] === ",") field.setSelectionRange(at + 1, at + 1);
        onKeyDown?.(event);
      }}
      onBlur={(event) => { setTyped(null); onBlur?.(event); }}
    />
  );
}
