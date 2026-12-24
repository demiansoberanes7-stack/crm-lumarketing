import { cn } from "@/lib/utils";

/**
 * Teclado del teléfono para un campo numérico: con punto si admite decimales,
 * solo dígitos si no. Sin un mínimo de cero no se toca, porque el teclado de
 * dígitos del iPhone no tiene signo negativo.
 */
export function numericKeyboard(
  type: string | undefined,
  min: string | number | undefined,
  step: string | number | undefined
): "decimal" | "numeric" | undefined {
  if (type !== "number" || min === undefined || Number(min) < 0) return undefined;
  return step !== undefined && !Number.isInteger(Number(step)) ? "decimal" : "numeric";
}

export function Input({
  className,
  ...props
}: React.ComponentPropsWithRef<"input">) {
  return (
    <input
      className={cn(
        "relief-sm flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm transition-[border-color,box-shadow] placeholder:text-text-3 focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand-soft disabled:cursor-not-allowed disabled:opacity-50",
        className
      )}
      inputMode={numericKeyboard(props.type, props.min, props.step)}
      {...props}
    />
  );
}
