import { parseDate } from "./engine";
import type { CellRaw } from "./model";

const iso = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

/**
 * Valor al arrastrar la esquina: `step` cuenta desde la primera celda copiada.
 * Dos o más números continúan la serie, las fechas avanzan por día y lo demás se repite.
 */
export function fillSeries(line: CellRaw[], step: number): CellRaw {
  const repeated = line[((step % line.length) + line.length) % line.length] ?? null;
  const dates = line.map((raw) => typeof raw === "string" ? parseDate(raw) : null);
  if (dates.every((date) => date !== null)) {
    const days = dates.map((date) => Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000));
    const gap = line.length === 1 ? 1 : days[1]! - days[0]!;
    if (days.some((day, index) => day !== days[0]! + gap * index)) return repeated;
    const first = dates[0]!;
    const date = new Date(first.getFullYear(), first.getMonth(), first.getDate() + gap * step);
    return String(line[0]).includes("/") ? iso(date).split("-").reverse().join("/") : iso(date);
  }
  const numbers = line.map((raw) => raw === null || raw === "" || typeof raw === "boolean" ? NaN : Number(raw));
  if (line.length < 2 || numbers.some(Number.isNaN)) return repeated;
  const gap = numbers[1]! - numbers[0]!;
  const steady = numbers.every((value, index) => Math.abs(value - (numbers[0]! + gap * index)) < 1e-9);
  return steady ? String(Number((numbers[0]! + gap * step).toPrecision(12))) : repeated;
}
