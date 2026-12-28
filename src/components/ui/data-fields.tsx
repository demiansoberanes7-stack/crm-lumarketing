import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type DataField = {
  label: string;
  value: ReactNode;
  /** Clase de color del valor, por ejemplo `text-danger-text`. */
  tone?: string;
};

const COLUMNS = {
  2: "grid-cols-2",
  3: "grid-cols-3",
  4: "grid-cols-2 sm:grid-cols-4",
  5: "grid-cols-2 sm:grid-cols-5",
} as const;

/**
 * Los datos de un registro, cada uno con su etiqueta y siempre en el mismo
 * lugar. Sustituye a los renglones unidos con puntos («2 pz · 1% merma · $4»),
 * que cambian de sitio según lo largo del nombre.
 *
 * `columns`: etiqueta arriba y valor abajo; para cifras que se comparan.
 * `lines`: un dato por renglón; para textos largos (nombres, fechas, correos).
 *
 * Usa `span` porque muchas filas son un botón, que no admite `dl`.
 */
export function DataFields({ items, layout = "columns", columns, className }: {
  items: (DataField | false | null | undefined | "")[];
  layout?: "columns" | "lines";
  /** Columnas fijas; sin indicarlo, una por dato. */
  columns?: keyof typeof COLUMNS;
  className?: string;
}) {
  const fields = items.filter((item): item is DataField => Boolean(item));
  if (fields.length === 0) return null;
  if (layout === "lines") {
    return (
      <span data-fields="lines" className={cn("grid gap-y-0.5 text-[13px] leading-snug", className)}>
        {fields.map((field) => (
          <span key={field.label} className="grid grid-cols-[5.25rem_minmax(0,1fr)] gap-x-2">
            <span className="text-text-2">{field.label}</span>{" "}
            <span className={cn("min-w-0 text-foreground [overflow-wrap:anywhere]", field.tone)}>{field.value}</span>
          </span>
        ))}
      </span>
    );
  }
  const size = columns ?? (Math.min(5, Math.max(2, fields.length)) as keyof typeof COLUMNS);
  return (
    <span data-fields="columns" className={cn("grid gap-x-3 gap-y-2", COLUMNS[size], className)}>
      {fields.map((field) => (
        <span key={field.label} className="min-w-0">
          <span className="block text-xs leading-snug text-text-2">{field.label}</span>{" "}
          <span className={cn("block text-sm font-medium leading-snug tabular-nums text-foreground [overflow-wrap:anywhere]", field.tone)}>{field.value}</span>
        </span>
      ))}
    </span>
  );
}
