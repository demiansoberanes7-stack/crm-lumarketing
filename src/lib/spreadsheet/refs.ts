/**
 * Lectura de fórmulas y de sus referencias (`B2`, `$A$1:C9`, `'Mi hoja'!D4`).
 *
 * El mismo lector sirve para calcular, para mover referencias al insertar o
 * borrar filas y para exportar a Excel: así las tres cosas entienden lo mismo.
 */
export type Axis = "row" | "col";

export type RefPoint = { x: number | null; y: number | null; absX: boolean; absY: boolean };
export type Ref = { sheet: string | null; from: RefPoint; to: RefPoint | null };

export type Token =
  | { type: "number" | "string" | "name" | "op" | "error" | "space"; text: string }
  | { type: "ref"; text: string; ref: Ref };

export class FormulaSyntaxError extends Error {}

export function columnName(index: number): string {
  let name = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}

export function columnIndex(name: string): number {
  let index = 0;
  for (const letter of name.toUpperCase()) index = index * 26 + letter.charCodeAt(0) - 64;
  return index - 1;
}

export const cellName = (x: number, y: number) => `${columnName(x)}${y + 1}`;

export function parseCellName(name: string): [number, number] | null {
  const match = /^([A-Z]{1,3})([1-9]\d{0,5})$/.exec(name);
  return match ? [columnIndex(match[1]!), Number(match[2]) - 1] : null;
}

export const isFormula = (value: unknown): value is string => typeof value === "string" && value.length > 1 && value.startsWith("=");

const SHEET = String.raw`(?:('(?:[^']|'')+'|[\p{L}_][\p{L}\p{N}_.]*)!)?`;
const REF = new RegExp(String.raw`${SHEET}(\$?)([A-Za-z]{1,3})(\$?)([1-9]\d{0,5})(?::(\$?)([A-Za-z]{1,3})(\$?)([1-9]\d{0,5}))?(?![\p{L}\p{N}_.(])`, "yu");
const COLUMNS = new RegExp(String.raw`${SHEET}(\$?)([A-Za-z]{1,3}):(\$?)([A-Za-z]{1,3})(?![\p{L}\p{N}_.(])`, "yu");
const NAME = /[\p{L}_][\p{L}\p{N}_.]*/uy;
const NUMBER = /(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;
const STRING = /"(?:[^"]|"")*"/y;
const ERROR = /#(?:REF!|N\/A|N\/D|VALUE!|DIV\/0!|NUM!|NAME\?)/y;
const OPERATOR = /<>|<=|>=|[-+*/^&=<>%(),;:]/y;
const SPACE = /\s+/y;

const unquote = (sheet: string | undefined) => !sheet ? null : sheet.startsWith("'") ? sheet.slice(1, -1).replaceAll("''", "'") : sheet;

/** `formula` llega sin el signo «=». */
export function tokenize(formula: string): Token[] {
  const tokens: Token[] = [];
  let at = 0;
  const take = (pattern: RegExp) => {
    pattern.lastIndex = at;
    const match = pattern.exec(formula);
    if (match) at = pattern.lastIndex;
    return match;
  };
  while (at < formula.length) {
    let match: RegExpExecArray | null;
    if ((match = take(SPACE))) tokens.push({ type: "space", text: match[0] });
    else if ((match = take(STRING))) tokens.push({ type: "string", text: match[0] });
    else if ((match = take(REF))) {
      const [text, sheet, absX, col, absY, row, absX2, col2, absY2, row2] = match;
      tokens.push({ type: "ref", text, ref: {
        sheet: unquote(sheet),
        from: { x: columnIndex(col!), y: Number(row) - 1, absX: !!absX, absY: !!absY },
        to: col2 ? { x: columnIndex(col2), y: Number(row2) - 1, absX: !!absX2, absY: !!absY2 } : null,
      } });
    } else if ((match = take(COLUMNS))) {
      const [text, sheet, abs, col, abs2, col2] = match;
      tokens.push({ type: "ref", text, ref: {
        sheet: unquote(sheet),
        from: { x: columnIndex(col!), y: null, absX: !!abs, absY: false },
        to: { x: columnIndex(col2!), y: null, absX: !!abs2, absY: false },
      } });
    } else if ((match = take(NUMBER))) tokens.push({ type: "number", text: match[0] });
    else if ((match = take(NAME))) tokens.push({ type: "name", text: match[0] });
    else if ((match = take(ERROR))) tokens.push({ type: "error", text: match[0] });
    else if ((match = take(OPERATOR))) tokens.push({ type: "op", text: match[0] });
    else throw new FormulaSyntaxError(`Símbolo inesperado en la posición ${at + 1}`);
  }
  return tokens;
}

const point = (p: RefPoint) => `${p.absX ? "$" : ""}${columnName(p.x!)}${p.y === null ? "" : `${p.absY ? "$" : ""}${p.y + 1}`}`;

export function quoteSheet(name: string): string {
  return /^[\p{L}_][\p{L}\p{N}_]*$/u.test(name) && !/^[A-Za-z]{1,3}\d+$/.test(name) ? name : `'${name.replaceAll("'", "''")}'`;
}

export function formatRef(ref: Ref): string {
  return `${ref.sheet === null ? "" : `${quoteSheet(ref.sheet)}!`}${point(ref.from)}${ref.to ? `:${point(ref.to)}` : ""}`;
}

/** Reescribe cada referencia; `null` la deja como #REF!. Una fórmula ilegible vuelve intacta. */
export function mapRefs(formula: string, map: (ref: Ref) => Ref | null): string {
  let tokens: Token[];
  try { tokens = tokenize(formula.slice(1)); } catch { return formula; }
  let changed = false;
  const text = tokens.map((token) => {
    if (token.type !== "ref") return token.text;
    const next = map(token.ref);
    if (next === token.ref) return token.text;
    changed = true;
    return next ? formatRef(next) : "#REF!";
  }).join("");
  return changed ? `=${text}` : formula;
}

const sameSheet = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const key = (axis: Axis) => (axis === "row" ? "y" : "x");

/** Fórmula de la hoja `own` después de insertar (`count` > 0) o borrar (`count` < 0) en `target`. */
export function shiftFormula(formula: string, own: string, target: string, axis: Axis, at: number, count: number): string {
  const k = key(axis);
  return mapRefs(formula, (ref) => {
    if (!sameSheet(ref.sheet ?? own, target) || ref.from[k] === null) return ref;
    const start = Math.min(ref.from[k]!, ref.to?.[k] ?? ref.from[k]!);
    const end = Math.max(ref.from[k]!, ref.to?.[k] ?? ref.from[k]!);
    let nextStart = start;
    let nextEnd = end;
    if (count > 0) {
      if (start >= at) nextStart += count;
      if (end >= at) nextEnd += count;
    } else {
      const removed = -count;
      const after = at + removed;
      if (start >= at && end < after) return null;
      nextStart = start >= after ? start - removed : Math.min(start, at);
      nextEnd = end >= after ? end - removed : end >= at ? at - 1 : end;
    }
    if (nextStart === start && nextEnd === end) return ref;
    return { ...ref, from: { ...ref.from, [k]: nextStart }, to: ref.to ? { ...ref.to, [k]: nextEnd } : null };
  });
}

/** Mover u ordenar: las referencias a una sola celda siguen a la celda; los rangos se quedan. */
export function reorderFormula(formula: string, own: string, target: string, axis: Axis, move: (index: number) => number): string {
  const k = key(axis);
  return mapRefs(formula, (ref) => {
    if (ref.to || !sameSheet(ref.sheet ?? own, target)) return ref;
    const next = move(ref.from[k]!);
    return next === ref.from[k] ? ref : { ...ref, from: { ...ref.from, [k]: next } };
  });
}

/** Copiar y rellenar: se desplaza lo relativo y se respeta lo fijado con `$`. */
export function offsetFormula(formula: string, dx: number, dy: number): string {
  if (!dx && !dy) return formula;
  const move = (p: RefPoint): RefPoint | null => {
    const x = p.absX ? p.x! : p.x! + dx;
    const y = p.y === null ? null : p.absY ? p.y : p.y + dy;
    return x < 0 || (y !== null && y < 0) ? null : { ...p, x, y };
  };
  return mapRefs(formula, (ref) => {
    const from = move(ref.from);
    const to = ref.to ? move(ref.to) : null;
    return from && (!ref.to || to) ? { ...ref, from, to } : null;
  });
}

/** Al renombrar una hoja, las fórmulas que la mencionan siguen apuntando a ella. */
export function renameSheetInFormula(formula: string, before: string, after: string): string {
  return mapRefs(formula, (ref) => (ref.sheet !== null && sameSheet(ref.sheet, before) ? { ...ref, sheet: after } : ref));
}
