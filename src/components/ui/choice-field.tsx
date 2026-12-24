"use client";

import { useIsPhone } from "@/components/use-is-phone";
import { cn } from "@/lib/utils";

export interface Choice {
  value: string;
  label: string;
}

/** Con más opciones que estas, los botones ocupan más de lo que ahorran. */
const MAX_BUTTONS = 6;

/**
 * Elegir entre pocas opciones: en teléfono, botones a la vista que se eligen
 * con un toque; en escritorio (o con muchas opciones), el selector de siempre.
 *
 * No lo envuelvas en un `<label>`: tocar el texto activaría el primer botón.
 */
export function ChoiceField({
  id,
  label,
  value,
  onChange,
  options,
  className,
  ...rest
}: {
  id?: string;
  /** Nombre del campo para lectores de pantalla. */
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Choice[];
  /** Clases del selector de escritorio. */
  className?: string;
}) {
  const phone = useIsPhone();

  if (phone && options.length <= MAX_BUTTONS) {
    return (
      <div {...rest} id={id} data-choice-field role="group" aria-label={label} className="flex flex-wrap gap-2">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={option.value === value}
            onClick={() => onChange(option.value)}
            className={cn(
              "min-h-11 min-w-[calc(50%-0.25rem)] flex-1 rounded-xl border px-3 py-2 text-sm font-medium",
              option.value === value
                ? "border-brand bg-brand-tint text-foreground"
                : "border-input bg-background text-text-2"
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
    );
  }

  return (
    <select
      {...rest}
      id={id}
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className={cn("h-9 w-full rounded-md border border-input bg-background px-3 text-sm", className)}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>{option.label}</option>
      ))}
    </select>
  );
}
