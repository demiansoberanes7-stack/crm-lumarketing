import { errorText, formatDate, type CellValue } from "./engine";

export const NUMBER_FORMATS = ["auto", "numero", "moneda", "porcentaje", "texto"] as const;
export type NumberFormat = (typeof NUMBER_FORMATS)[number];
export const NUMBER_FORMAT_LABELS: Record<NumberFormat, string> = {
  auto: "Automático", numero: "Número (1,200.00)", moneda: "Moneda ($1,200.00)", porcentaje: "Porcentaje (15%)", texto: "Texto, sin formato",
};

const group = (value: number, min: number, max: number) => value.toLocaleString("en-US", { minimumFractionDigits: min, maximumFractionDigits: max });

/** Años, teléfonos y códigos con cero inicial se dejan como se escribieron. */
function keepsDigits(raw: string): boolean {
  return /^(19|20)\d{2}$/.test(raw) || /^\d{10,}$/.test(raw) || /[$%]/.test(raw);
}

/** Texto que se ve en la celda. `raw` es lo escrito; `value`, lo que vale. */
export function displayValue(raw: unknown, value: CellValue, format: NumberFormat, formula: boolean): string {
  if (value === null) return "";
  if (value instanceof Error) return errorText(value);
  if (!formula && format === "texto") return String(raw);
  if (value instanceof Date) return formatDate(value);
  if (typeof value === "boolean") return value ? "VERDADERO" : "FALSO";
  if (typeof value === "string") return value;
  if (format === "moneda") return `${value < 0 ? "-" : ""}$${group(Math.abs(value), 2, 2)}`;
  if (format === "porcentaje") return `${group(value * 100, 0, 2)}%`;
  if (format === "numero") return group(value, 2, 2);
  if (format === "texto") return String(value);
  if (!formula) {
    const text = String(raw).trim();
    if (keepsDigits(text)) return text;
    const decimals = text.split(".")[1]?.length ?? 0;
    return group(value, Math.min(decimals, 10), Math.min(decimals, 10));
  }
  return Math.abs(value) > 0 && Math.abs(value) < 0.01 ? String(Number(value.toPrecision(3))) : group(value, 0, 2);
}

/** Clave para ordenar por lo que se ve: números y fechas por su valor, no letra por letra. */
export function sortKey(text: string): number | string {
  const date = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
  if (date) return Number(`${date[3]}${date[2]}${date[1]}`);
  return /^-?\$?[\d,]*\.?\d+%?$/.test(text) ? Number(text.replace(/[$,%]/g, "")) : text.toLowerCase();
}

export function compareSortKeys(a: string, b: string, descending: boolean): number {
  if (a === "" || b === "") return a === b ? 0 : a === "" ? 1 : -1;
  const left = sortKey(a);
  const right = sortKey(b);
  const order = typeof left === "string" && typeof right === "string" ? left.localeCompare(right, "es")
    : typeof left === typeof right ? Number(left) - Number(right) : typeof left === "number" ? -1 : 1;
  return descending ? -order : order;
}
