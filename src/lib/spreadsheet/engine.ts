import { canonicalFunction } from "./functions";
import { FormulaSyntaxError, isFormula, tokenize, type Ref, type Token } from "./refs";

/**
 * Cálculo de fórmulas SIN ejecutar código.
 *
 * El evaluador que trae jspreadsheet arma un `new Function` con el texto de las
 * celdas: como las hojas se comparten entre cuentas, quien escribiera una celda
 * podría ejecutar código en la sesión del propietario. Aquí la fórmula se lee,
 * se convierte en árbol y solo puede llamar funciones de la tabla recibida
 * (`@formulajs/formulajs`, la misma colección de funciones de Excel).
 */
export type CellValue = string | number | boolean | Date | Error | null;
type Matrix = CellValue[][];
type Value = CellValue | Matrix;
export type SheetData = { name: string; data: readonly (readonly unknown[])[] };
export type FunctionTable = Record<string, unknown>;

const DAY = 86_400_000;
const MAX_TEXT = 32_767;
const MAX_RANGE = 250_000;

const ERRORS: Record<string, string> = {
  "#VALUE!": "#¡VALOR!", "#DIV/0!": "#¡DIV/0!", "#N/A": "#N/D", "#NAME?": "#¿NOMBRE?", "#REF!": "#¡REF!", "#NUM!": "#¡NUM!",
};
const fail = (code: string) => new Error(code);
/** Texto del error como lo escribe Excel en español. */
export const errorText = (error: Error) => ERRORS[error.message] ?? (error.message.startsWith("#") ? error.message : "#ERROR!");

type Node =
  | { kind: "value"; value: CellValue }
  | { kind: "ref"; ref: Ref }
  | { kind: "call"; name: string; args: Node[] }
  | { kind: "unary"; op: string; arg: Node }
  | { kind: "binary"; op: string; left: Node; right: Node };

const BINARY: Record<string, number> = { "=": 1, "<>": 1, "<": 1, ">": 1, "<=": 1, ">=": 1, "&": 2, "+": 3, "-": 3, "*": 4, "/": 4, "^": 5 };

function parse(formula: string): Node {
  const tokens = tokenize(formula).filter((token) => token.type !== "space");
  let at = 0;
  const peek = (text: string) => tokens[at]?.type === "op" && tokens[at]!.text === text;
  const expect = (text: string) => { if (!peek(text)) throw new FormulaSyntaxError(`Falta «${text}»`); at++; };

  const primary = (): Node => {
    const token: Token | undefined = tokens[at++];
    if (!token) throw new FormulaSyntaxError("La fórmula está incompleta");
    if (token.type === "number") return { kind: "value", value: Number(token.text) };
    if (token.type === "string") return { kind: "value", value: token.text.slice(1, -1).replaceAll('""', '"') };
    if (token.type === "error") return { kind: "value", value: fail(token.text === "#N/D" ? "#N/A" : token.text) };
    if (token.type === "ref") return { kind: "ref", ref: token.ref };
    if (token.type === "name") {
      const name = canonicalFunction(token.text);
      if (!peek("(")) {
        if (name === "TRUE" || name === "FALSE") return { kind: "value", value: name === "TRUE" };
        return { kind: "value", value: fail("#NAME?") };
      }
      at++;
      const args: Node[] = [];
      if (!peek(")")) {
        do {
          args.push(peek(",") || peek(";") || peek(")") ? { kind: "value", value: null } : expression(0));
        } while ((peek(",") || peek(";")) && ++at);
      }
      expect(")");
      return { kind: "call", name, args };
    }
    if (token.text === "(") { const inner = expression(0); expect(")"); return inner; }
    if (token.text === "-" || token.text === "+") return { kind: "unary", op: token.text, arg: postfix() };
    throw new FormulaSyntaxError(`«${token.text}» no va ahí`);
  };
  const postfix = (): Node => {
    let node = primary();
    while (peek("%")) { at++; node = { kind: "unary", op: "%", arg: node }; }
    return node;
  };
  const expression = (floor: number): Node => {
    let left = postfix();
    for (;;) {
      const token = tokens[at];
      const power = token?.type === "op" ? BINARY[token.text] : undefined;
      if (!power || power <= floor) return left;
      at++;
      left = { kind: "binary", op: token!.text, left, right: expression(power) };
    }
  };

  const tree = expression(0);
  if (at < tokens.length) throw new FormulaSyntaxError(`«${tokens[at]!.text}» no va ahí`);
  return tree;
}

function refsOf(node: Node): Ref[] {
  if (node.kind === "ref") return [node.ref];
  if (node.kind === "unary") return refsOf(node.arg);
  if (node.kind === "binary") return [...refsOf(node.left), ...refsOf(node.right)];
  return node.kind === "call" ? node.args.flatMap(refsOf) : [];
}

const NUMERIC = /^-?\$?\s?-?(?:\d{1,3}(?:,\d{3})+|\d+)?(?:\.\d+)?\s?%?$/;

/** Fecha escrita como 2026-03-15 o 15/03/2026; `null` si no es una fecha real. */
export function parseDate(text: string): Date | null {
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T]00:00(?::00)?)?$/.exec(text);
  const local = iso ? null : /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  const parts = iso ? [iso[1], iso[2], iso[3]] : local ? [local[3], local[2], local[1]] : null;
  if (!parts) return null;
  const [year, month, day] = parts.map(Number) as [number, number, number];
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : null;
}

/** Lo que vale un dato escrito a mano: «$1,200.50» es 1200.5 y «15%» es 0.15. */
export function readCell(raw: unknown): CellValue {
  if (raw === null || raw === undefined || raw === "") return null;
  if (typeof raw === "number" || typeof raw === "boolean") return raw;
  const text = String(raw);
  const trimmed = text.trim();
  if (/\d/.test(trimmed) && NUMERIC.test(trimmed) && !/^-?0\d/.test(trimmed)) {
    const number = Number(trimmed.replace(/[$,%\s]/g, ""));
    if (Number.isFinite(number)) return trimmed.endsWith("%") ? Number((number / 100).toPrecision(15)) : number;
  }
  return parseDate(trimmed) ?? text;
}

const serial = (date: Date) => Math.round((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - Date.UTC(1899, 11, 30)) / DAY);
const fromSerial = (value: number) => new Date(1899, 11, 30 + Math.floor(value));
export { serial as dateSerial };

function toNumber(value: CellValue): number | Error {
  if (value instanceof Error) return value;
  if (value === null) return 0;
  if (value instanceof Date) return serial(value);
  if (typeof value === "string") {
    const read = readCell(value);
    return typeof read === "number" ? read : read instanceof Date ? serial(read) : fail("#VALUE!");
  }
  return Number(value);
}

function toText(value: CellValue): string {
  if (value === null) return "";
  if (typeof value === "boolean") return value ? "VERDADERO" : "FALSO";
  return value instanceof Date ? formatDate(value) : String(value);
}

export function formatDate(date: Date): string {
  return `${String(date.getDate()).padStart(2, "0")}/${String(date.getMonth() + 1).padStart(2, "0")}/${date.getFullYear()}`;
}

const truthy = (value: CellValue) => typeof value === "string" ? canonicalFunction(value) === "TRUE" : !!value;
const isMatrix = (value: Value): value is Matrix => Array.isArray(value);
const single = (value: Value): CellValue => isMatrix(value) ? (value.length === 1 && value[0]!.length === 1 ? value[0]![0]! : fail("#VALUE!")) : value;

function compare(left: CellValue, right: CellValue): number {
  const plain = (value: CellValue, other: CellValue) =>
    value instanceof Date ? serial(value) : value === null ? (typeof other === "string" ? "" : 0) : typeof value === "string" ? value.toLowerCase() : value;
  const a = plain(left, right) as string | number | boolean;
  const b = plain(right, left) as string | number | boolean;
  // Como en Excel: número < texto < lógico.
  const rank = (value: string | number | boolean) => typeof value === "number" ? 0 : typeof value === "string" ? 1 : 2;
  if (rank(a) !== rank(b)) return rank(a) - rank(b);
  return a < b ? -1 : a > b ? 1 : 0;
}

function lookupFunction(table: FunctionTable, name: string): ((...args: unknown[]) => unknown) | null {
  let found: unknown = table;
  for (const part of name.split(".")) {
    if (found === null || (typeof found !== "object" && typeof found !== "function") || !Object.hasOwn(found, part)) return null;
    found = (found as Record<string, unknown>)[part];
  }
  return typeof found === "function" ? found as (...args: unknown[]) => unknown : null;
}

export class SpreadsheetEngine {
  private readonly cache = new Map<string, CellValue>();
  private readonly running = new Set<string>();
  private readonly trees = new Map<string, Node | null>();
  private readonly queued = new Set<string>();
  private readonly byName = new Map<string, number>();

  constructor(private readonly sheets: readonly SheetData[], private readonly functions: FunctionTable) {
    sheets.forEach((sheet, index) => this.byName.set(sheet.name.toLowerCase(), index));
  }

  /** Valor calculado de una celda. Una referencia circular vale `#CIRCULAR!`, nunca cuelga la hoja. */
  value(sheet: number, x: number, y: number): CellValue {
    if (this.running.size === 0) this.resolveChain(sheet, x, y);
    return this.compute(sheet, x, y);
  }

  private raw(sheet: number, x: number, y: number): unknown {
    return this.sheets[sheet]?.data[y]?.[x];
  }

  private tree(raw: string): Node | null {
    let tree = this.trees.get(raw);
    if (tree === undefined) {
      try { tree = parse(raw.slice(1)); } catch { tree = null; }
      this.trees.set(raw, tree);
    }
    return tree;
  }

  /**
   * Calcula primero las celdas de las que depende la pedida, sin recursión: un
   * saldo acumulado de miles de renglones agotaría la pila del navegador.
   */
  private resolveChain(sheet: number, x: number, y: number): void {
    const stack: { cell: [number, number, number]; ready: boolean }[] = [{ cell: [sheet, x, y], ready: false }];
    while (stack.length) {
      const top = stack[stack.length - 1]!;
      const [s, cx, cy] = top.cell;
      if (top.ready) { stack.pop(); this.compute(s, cx, cy); continue; }
      top.ready = true;
      const raw = this.raw(s, cx, cy);
      const id = `${s}:${cx}:${cy}`;
      if (!isFormula(raw) || this.queued.has(id)) { stack.pop(); continue; }
      this.queued.add(id);
      const tree = this.tree(raw);
      if (!tree) continue;
      for (const ref of refsOf(tree)) {
        const box = this.box(ref, s);
        if (!box) continue;
        for (let row = box.y1; row <= box.y2; row++) for (let col = box.x1; col <= box.x2; col++) {
          if (isFormula(this.raw(box.sheet, col, row)) && !this.queued.has(`${box.sheet}:${col}:${row}`)) stack.push({ cell: [box.sheet, col, row], ready: false });
        }
      }
    }
  }

  private compute(sheet: number, x: number, y: number): CellValue {
    const raw = this.raw(sheet, x, y);
    if (!isFormula(raw)) return readCell(raw);
    const id = `${sheet}:${x}:${y}`;
    const known = this.cache.get(id);
    if (known !== undefined) return known;
    if (this.running.has(id)) return fail("#CIRCULAR!");
    const tree = this.tree(raw);
    this.running.add(id);
    let result: CellValue;
    try {
      const value = tree ? this.evaluate(tree, sheet, x, y) : fail("#ERROR!");
      result = isMatrix(value) ? value[0]?.[0] ?? null : value;
      if (typeof result === "number" && !Number.isFinite(result)) result = fail(Number.isNaN(result) ? "#NUM!" : "#DIV/0!");
      if (typeof result === "string" && result.length > MAX_TEXT) result = fail("#VALUE!");
      result ??= 0;
    } catch {
      result = fail("#VALUE!");
    }
    this.running.delete(id);
    this.cache.set(id, result);
    return result;
  }

  private box(ref: Ref, own: number): { sheet: number; x1: number; x2: number; y1: number; y2: number } | null {
    const sheet = ref.sheet === null ? own : this.byName.get(ref.sheet.toLowerCase());
    if (sheet === undefined) return null;
    const to = ref.to ?? ref.from;
    const last = this.sheets[sheet]!.data.length - 1;
    const y1 = ref.from.y === null ? 0 : Math.min(ref.from.y, to.y!);
    return {
      sheet, x1: Math.min(ref.from.x!, to.x!), x2: Math.max(ref.from.x!, to.x!), y1,
      y2: Math.min(ref.from.y === null ? Infinity : Math.max(ref.from.y, to.y!), Math.max(y1, last)),
    };
  }

  private range(ref: Ref, own: number): Value {
    const box = this.box(ref, own);
    if (!box) return fail("#REF!");
    if (!ref.to) return this.compute(box.sheet, ref.from.x!, ref.from.y!);
    if ((box.x2 - box.x1 + 1) * (box.y2 - box.y1 + 1) > MAX_RANGE) return fail("#NUM!");
    const rows: Matrix = [];
    for (let y = box.y1; y <= box.y2; y++) {
      const row: CellValue[] = [];
      for (let x = box.x1; x <= box.x2; x++) row.push(this.compute(box.sheet, x, y));
      rows.push(row);
    }
    return rows;
  }

  private evaluate(node: Node, sheet: number, x: number, y: number): Value {
    const run = (child: Node) => this.evaluate(child, sheet, x, y);
    const one = (child: Node) => single(run(child));
    if (node.kind === "value") return node.value;
    if (node.kind === "ref") return this.range(node.ref, sheet);
    if (node.kind === "unary") {
      const value = toNumber(one(node.arg));
      return value instanceof Error ? value : node.op === "%" ? value / 100 : node.op === "-" ? -value : value;
    }
    if (node.kind === "binary") return this.operate(node.op, one(node.left), one(node.right));

    const { name, args } = node;
    const arg = (index: number): CellValue => args[index] ? one(args[index]!) : null;
    switch (name) {
      case "IF": {
        const test = arg(0);
        if (test instanceof Error) return test;
        if (truthy(test)) return args[1] ? run(args[1]) : true;
        return args[2] ? run(args[2]) : false;
      }
      case "IFS":
        for (let index = 0; index + 1 < args.length; index += 2) {
          const test = arg(index);
          if (test instanceof Error) return test;
          if (truthy(test)) return run(args[index + 1]!);
        }
        return fail("#N/A");
      case "IFERROR": { const value = one(args[0]!); return value instanceof Error ? arg(1) : value; }
      case "IFNA": { const value = one(args[0]!); return value instanceof Error && value.message === "#N/A" ? arg(1) : value; }
      case "ISERROR": return arg(0) instanceof Error;
      case "ISNA": { const value = arg(0); return value instanceof Error && value.message === "#N/A"; }
      case "ISBLANK": return arg(0) === null;
      case "AND": case "OR": {
        const values = args.flatMap((child) => { const value = run(child); return isMatrix(value) ? value.flat().filter((item) => item !== null) : [value]; });
        return values.find((value) => value instanceof Error) ?? (name === "AND" ? values.every(truthy) : values.some(truthy));
      }
      case "NOT": { const value = arg(0); return value instanceof Error ? value : !truthy(value); }
      case "ROW": return args[0]?.kind === "ref" ? (args[0].ref.from.y ?? 0) + 1 : y + 1;
      case "COLUMN": return args[0]?.kind === "ref" ? args[0].ref.from.x! + 1 : x + 1;
      case "ROWS": case "COLUMNS": { const value = args[0] ? run(args[0]) : null; return !isMatrix(value) ? 1 : name === "ROWS" ? value.length : value[0]?.length ?? 0; }
      case "TODAY": { const now = new Date(); return new Date(now.getFullYear(), now.getMonth(), now.getDate()); }
      // Con días de calendario: restar horas pierde un día al cruzar el horario de verano.
      case "DAYS": return this.operate("-", toNumber(arg(0)), toNumber(arg(1)));
      case "DATEDIF":
        if (String(arg(2)).toUpperCase() === "D") {
          const days = this.operate("-", toNumber(arg(1)), toNumber(arg(0)));
          return typeof days === "number" && days < 0 ? fail("#NUM!") : days;
        }
        break;
      case "XLOOKUP": {
        const wanted = arg(0);
        const [keys, results] = [args[1], args[2]].map((child) => { const value = child ? run(child) : null; return isMatrix(value) ? value.flat() : [value]; });
        const found = keys!.findIndex((key) => key !== null && compare(key, wanted) === 0);
        return found < 0 ? (args[3] ? arg(3) : fail("#N/A")) : results![found] ?? null;
      }
      case "REPT": {
        const text = toText(arg(0));
        const times = toNumber(arg(1));
        return times instanceof Error ? times : times < 0 || text.length * times > MAX_TEXT ? fail("#VALUE!") : text.repeat(times);
      }
    }
    const fn = lookupFunction(this.functions, name);
    if (!fn) return fail("#NAME?");
    const result = fn(...args.map(run));
    if (result === undefined) return fail("#VALUE!");
    return Array.isArray(result) ? (Array.isArray(result[0]) ? result as Matrix : [result as CellValue[]]) : result as CellValue;
  }

  private operate(op: string, left: CellValue, right: CellValue): CellValue {
    if (left instanceof Error) return left;
    if (right instanceof Error) return right;
    if (op === "&") return toText(left) + toText(right);
    if (op in COMPARE) return COMPARE[op]!(compare(left, right));
    const a = toNumber(left);
    const b = toNumber(right);
    if (a instanceof Error) return a;
    if (b instanceof Error) return b;
    // Fecha ± días sigue siendo fecha; fecha − fecha son días.
    const isDate = (op === "+" && left instanceof Date !== right instanceof Date) || (op === "-" && left instanceof Date && !(right instanceof Date));
    if (op === "+") return isDate ? fromSerial(a + b) : a + b;
    if (op === "-") return isDate ? fromSerial(a - b) : a - b;
    if (op === "*") return a * b;
    if (op === "/") return b === 0 ? fail("#DIV/0!") : a / b;
    return a ** b;
  }
}

const COMPARE: Record<string, (order: number) => boolean> = {
  "=": (order) => order === 0, "<>": (order) => order !== 0, "<": (order) => order < 0,
  ">": (order) => order > 0, "<=": (order) => order <= 0, ">=": (order) => order >= 0,
};
