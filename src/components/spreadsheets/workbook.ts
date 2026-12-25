import { errorText, SpreadsheetEngine, type FunctionTable } from "@/lib/spreadsheet/engine";
import { compareSortKeys, displayValue } from "@/lib/spreadsheet/format";
import { fillSeries } from "@/lib/spreadsheet/fill";
import {
  emptyWorksheet, FORMAT_PROPERTY, freeSheetName, newSheetId, parseStyle, SHEET_LIMITS, STYLE_PROPERTIES, styleFormat, trimData,
  type CellRaw, type ColumnType, type SpreadsheetContent, type Worksheet,
} from "@/lib/spreadsheet/model";
import { cellName, columnName, isFormula, offsetFormula, renameSheetInFormula, reorderFormula, shiftFormula, type Axis } from "@/lib/spreadsheet/refs";
import { PHONE } from "./use-phone";
import { DICTIONARY, type Jss, type JssHistory, type JssMenuItem, type JssWorksheet } from "./jss";

/**
 * Une la rejilla de jspreadsheet con el modelo del CRM.
 *
 * jspreadsheet pinta, selecciona, edita y lleva el historial de deshacer; aquí
 * vive lo que cambia respecto al original: el cálculo seguro, las referencias
 * entre hojas y con `$`, copiar y rellenar fórmulas, y qué se guarda.
 */
export type Range = { x1: number; y1: number; x2: number; y2: number };
export type Cell = { x: number; y: number };
export type SelectionInfo = {
  /** La celda que se edita; en una selección de varias, la primera que se tocó. */
  cell: Cell;
  range: Range; name: string; raw: string; style: Record<string, string>; comment: string; merged: boolean;
  column: { title: string; type: ColumnType; options: string[] };
  summary: { count: number; sum: number; average: number } | null;
};
export type WorkbookEvents = {
  change: () => void;
  /** Cambiaron las pestañas o cuál está abierta. */
  sheets: () => void;
  select: (info: SelectionInfo | null) => void;
  notice: (message: string) => void;
  save: () => void;
  editComment: () => void;
  editColumn: () => void;
  /** En el teléfono: escribir en la barra de abajo, no dentro de la celda. */
  editCell: () => void;
};

type Grid = { host: HTMLDivElement; element: HTMLDivElement; freezeCss: HTMLStyleElement; ws: JssWorksheet };
type FormulaCell = { x: number; y: number; raw: string };
type Patch = { sheet: string; before: FormulaCell; after: FormulaCell };
type Clip = { text: string; x: number; y: number; matrix: CellRaw[][]; styles: string[][]; cut: boolean };

const DEFAULT_WIDTH = 120;
const INDEX_WIDTH = 50;
const PHONE_INDEX_WIDTH = 36;
/** Parte de la pantalla del teléfono que puede ocupar una columna, y todas las fijas juntas. */
const PHONE_COLUMN = 0.6;
const PHONE_FROZEN = 0.65;
const DEFAULT_ALIGN = "start";
const REPAINT = new Set([
  "onafterchanges", "onundo", "onredo", "oninsertrow", "ondeleterow", "oninsertcolumn", "ondeletecolumn", "onmoverow", "onmovecolumn",
  "onsort", "onresizerow", "onresizecolumn", "onchangestyle", "onmerge", "onunmerge", "onchangeheader", "oncomments",
]);
const EMPTY_BORDERS = { "border-top": "", "border-right": "", "border-bottom": "", "border-left": "" };

export class Workbook {
  private sheets: Worksheet[];
  private activeId: string;
  private readonly grids = new Map<string, Grid>();
  private readonly patches = new WeakMap<JssHistory, Patch[]>();
  private formulas = new Map<string, FormulaCell[]>();
  private clip: Clip | null = null;
  private painting = false;
  private disposed = false;
  private readonly phone = window.matchMedia(PHONE);
  private readonly resized: ResizeObserver;
  private editingSince = 0;
  private tapped: Element | null = null;

  constructor(
    private readonly container: HTMLElement,
    content: SpreadsheetContent,
    private readonly jss: Jss,
    private readonly functions: FunctionTable,
    private readonly editable: boolean,
    private readonly events: WorkbookEvents,
  ) {
    this.sheets = content.sheets;
    this.activeId = content.sheets[0]!.id;
    jss.setDictionary(DICTIONARY);
    document.addEventListener("focusin", this.followFocus);
    document.addEventListener("pointerdown", this.followPointer, true);
    window.addEventListener("mouseup", this.releaseOutside, true);
    this.phone.addEventListener("change", this.fitColumns);
    // Al abrirse el teclado la hoja encoge: la celda que se escribe debe seguir a la vista.
    this.resized = new ResizeObserver(() => { this.fitColumns(); if (this.phone.matches) this.reveal(); });
    this.resized.observe(container);
    this.open(this.activeId);
  }

  destroy(): void {
    this.disposed = true;
    this.phone.removeEventListener("change", this.fitColumns);
    this.resized.disconnect();
    document.removeEventListener("focusin", this.followFocus);
    document.removeEventListener("pointerdown", this.followPointer, true);
    window.removeEventListener("mouseup", this.releaseOutside, true);
    this.jss.current = null;
    for (const id of [...this.grids.keys()]) this.unmount(id);
  }

  // ── Hojas ──
  get tabs(): { id: string; name: string }[] { return this.sheets.map(({ id, name }) => ({ id, name })); }
  get active(): string { return this.activeId; }
  private get grid(): Grid | undefined { return this.grids.get(this.activeId); }
  private sheet(id: string): Worksheet { return this.sheets.find((sheet) => sheet.id === id)!; }
  private data(id: string): CellRaw[][] { return this.grids.get(id)?.ws.options.data ?? this.sheet(id).data; }

  open(id: string): void {
    this.closeEditor();
    this.activeId = id;
    if (!this.grids.has(id)) this.mount(id);
    for (const [key, grid] of this.grids) grid.host.hidden = key !== id;
    this.jss.current = null;
    this.paint();
    this.events.sheets();
    this.reportSelection();
  }

  addSheet(sheet: Worksheet = emptyWorksheet("")): void {
    if (this.sheets.length >= SHEET_LIMITS.sheets) return this.events.notice(`Un archivo admite hasta ${SHEET_LIMITS.sheets} hojas.`);
    this.sheets.push({ ...sheet, id: newSheetId(), name: freeSheetName(this.sheets.map(({ name }) => name), sheet.name) });
    this.events.change();
    this.open(this.sheets[this.sheets.length - 1]!.id);
  }

  duplicateSheet(id: string): void {
    const source = this.snapshot(id);
    const copy = structuredClone(source);
    this.addSheet({ ...copy, name: `${source.name.slice(0, SHEET_LIMITS.sheetName - 6)} copia` });
  }

  renameSheet(id: string, wanted: string): void {
    const sheet = this.sheet(id);
    const name = freeSheetName(this.sheets.filter((item) => item.id !== id).map((item) => item.name), wanted);
    if (!wanted.trim() || name === sheet.name) return;
    this.readFormulas();
    for (const [key, cells] of this.formulas) for (const cell of cells) this.write(key, { ...cell, raw: renameSheetInFormula(cell.raw, sheet.name, name) });
    sheet.name = name;
    this.events.sheets();
    this.changed();
  }

  moveSheet(id: string, step: -1 | 1): void {
    const from = this.sheets.findIndex((sheet) => sheet.id === id);
    const to = from + step;
    if (to < 0 || to >= this.sheets.length) return;
    this.sheets.splice(to, 0, this.sheets.splice(from, 1)[0]!);
    this.events.sheets();
    this.events.change();
  }

  deleteSheet(id: string): void {
    if (this.sheets.length === 1) return;
    const index = this.sheets.findIndex((sheet) => sheet.id === id);
    this.sheets.splice(index, 1);
    this.unmount(id);
    this.events.change();
    this.open(id === this.activeId ? this.sheets[Math.max(0, index - 1)]!.id : this.activeId);
  }

  content(): SpreadsheetContent {
    return { sheets: this.sheets.map((sheet) => this.snapshot(sheet.id)) };
  }

  /** Lo que se guarda de una hoja, leído de la rejilla si está abierta. */
  private snapshot(id: string): Worksheet {
    const sheet = this.sheet(id);
    const ws = this.grids.get(id)?.ws;
    if (!ws) return sheet;
    const styles: Worksheet["styles"] = {};
    const comments: Worksheet["comments"] = {};
    ws.records.forEach((row, y) => row.forEach(({ element }, x) => {
      // Dentro de una celda combinada todas apuntan al mismo elemento.
      if (Number(element.dataset.x) !== x || Number(element.dataset.y) !== y) return;
      const style = Object.entries(this.styleOf(element)).map(([property, value]) => `${property}: ${value}`).join("; ");
      if (style) styles[cellName(x, y)] = style;
      if (element.classList.contains("jss_comments")) comments[cellName(x, y)] = element.title.slice(0, SHEET_LIMITS.comment);
    }));
    const heights: Worksheet["heights"] = {};
    ws.rows.forEach(({ element }, y) => { const height = parseInt(element.style.height, 10); if (height >= 10) heights[String(y)] = Math.min(height, 1000); });
    return {
      ...sheet, rows: ws.records.length, cols: ws.headers.length, data: trimData(ws.options.data), styles, comments, heights, merges: ws.getMerge(),
      columns: ws.headers.map((header, x) => {
        const width = Math.round(Number(ws.cols[x]!.colElement.getAttribute("width")));
        const column = ws.options.columns[x] ?? {};
        const type = column.type && column.type !== "text" ? column.type as ColumnType : undefined;
        return {
          ...(width && width !== DEFAULT_WIDTH ? { width: Math.min(1200, Math.max(20, width)) } : {}),
          ...(header.title ? { title: header.title.slice(0, SHEET_LIMITS.title) } : {}),
          ...(type ? { type } : {}), ...(type === "dropdown" ? { options: column.source ?? [] } : {}),
        };
      }),
    };
  }

  private styleOf(element: HTMLElement): Record<string, string> {
    // Casi todas las celdas llevan solo la alineación por omisión: no se inspeccionan una por una.
    if (element.style.length <= 1 && element.style.textAlign === DEFAULT_ALIGN) return {};
    const style = STYLE_PROPERTIES.flatMap((property) => { const value = element.style.getPropertyValue(property); return value ? [`${property}: ${value}`] : []; });
    return parseStyle(style.join(";"));
  }

  // ── Rejilla ──
  private mount(id: string): void {
    const sheet = this.sheet(id);
    const host = document.createElement("div");
    host.className = "sheet-grid";
    const freezeCss = document.createElement("style");
    const element = document.createElement("div");
    host.append(freezeCss, element);
    this.container.append(host);
    const data = Array.from({ length: sheet.rows }, (_, y) => Array.from({ length: sheet.cols }, (_, x) => sheet.data[y]?.[x] ?? ""));
    const [ws] = this.jss(element, {
      root: element, about: false, allowExport: false, parseFormulas: false, parseHTML: false, autoIncrement: false,
      contextMenu: (_ws: unknown, x: string | null, _y: unknown, _e: unknown, items: JssMenuItem[], role: string) => this.menu(items, role, x),
      sorting: (descending: number) => (a: [number, unknown], b: [number, unknown]) => compareSortKeys(String(a[1] ?? ""), String(b[1] ?? ""), !!descending),
      onevent: (event: string, ...args: unknown[]) => this.handle(id, event, args),
      worksheets: [{
        worksheetName: sheet.name, data, minDimensions: [sheet.cols, sheet.rows], editable: this.editable,
        columns: Array.from({ length: sheet.cols }, (_, x) => {
          const { width, title, type, options } = sheet.columns[x] ?? {};
          return { width: width ?? DEFAULT_WIDTH, title, type: type ?? "text", ...(type === "dropdown" ? { source: options ?? [] } : {}), ...(type === "calendar" ? { options: { format: "DD/MM/YYYY" } } : {}) };
        }),
        rows: Object.fromEntries(Object.entries(sheet.heights).map(([y, height]) => [y, { height: `${height}px` }])),
        mergeCells: structuredClone(sheet.merges), comments: { ...sheet.comments }, style: { ...sheet.styles },
        defaultColWidth: DEFAULT_WIDTH, defaultColAlign: DEFAULT_ALIGN, tableOverflow: true, tableWidth: "100%", tableHeight: "100%",
        lazyLoading: sheet.rows > 300, filters: sheet.filters, search: true, allowRenameColumn: false, allowComments: false,
        allowInsertRow: this.editable, allowInsertColumn: this.editable, allowDeleteRow: this.editable, allowDeleteColumn: this.editable,
        columnSorting: this.editable, columnDrag: this.editable, rowDrag: this.editable, columnResize: this.editable, rowResize: this.editable,
      }],
    });
    if (!ws) throw new Error("La hoja no se pudo abrir");
    ws.history = [];
    ws.historyIndex = -1;
    // Al abrir una celda del borde, el aviso del desplazamiento que la trajo a la vista llega
    // después y jspreadsheet cerraría la lista o el calendario recién abiertos.
    const scrolled = ws.content.onscroll;
    ws.content.onscroll = (event) => { if (!ws.edition || performance.now() - this.editingSince > 250) scrolled?.call(ws.content, event); };
    this.grids.set(id, { host, element, freezeCss, ws });
    element.addEventListener("mouseup", this.fillFromCorner, true);
    element.addEventListener("dblclick", this.fillDown, true);
    element.addEventListener("paste", this.pasteEvent, true);
    element.addEventListener("keydown", this.shortcut, true);
    element.addEventListener("mousedown", this.keepKeyboard, true);
    element.addEventListener("click", this.clickCell, true);
    element.addEventListener("touchstart", this.touchCell, { capture: true, passive: true });
  }

  private unmount(id: string): void {
    const grid = this.grids.get(id);
    if (!grid) return;
    this.grids.delete(id);
    // La limpieza de jspreadsheet retira también el teclado del documento: solo al irse la última.
    this.jss.destroy(grid.element, this.grids.size === 0);
    grid.host.remove();
  }

  /** Cambios que jspreadsheet solo admite al crear la rejilla. Reinicia el historial de esa hoja. */
  private remount(patch: Partial<Worksheet>): void {
    const id = this.activeId;
    const at = this.sheets.findIndex((sheet) => sheet.id === id);
    const range = this.selection();
    this.sheets[at] = { ...this.snapshot(id), ...patch };
    this.unmount(id);
    this.open(id);
    if (range) this.grid?.ws.updateSelectionFromCoords(range.x1, range.y1, range.x2, range.y2);
    this.events.change();
  }

  private menu(items: JssMenuItem[], role: string, x: string | null): JssMenuItem[] | false {
    if (!["header", "row", "cell"].includes(role)) return false;
    const list = items.filter((item) => item.type !== "line" || role !== "cell").map((item) =>
      item.title?.startsWith(DICTIONARY.Paste!) ? { ...item, onclick: () => void this.pasteFromMenu() } : item
    ).filter((item) => this.editable || item.title?.startsWith(DICTIONARY.Copy!));
    if (!this.editable) return list;
    if (role === "cell") return [...list, { type: "line" }, { title: "Comentario…", onclick: this.events.editComment }];
    if (role === "header" && x !== null) return [{ title: "Título y tipo de columna…", onclick: this.events.editColumn }, { type: "line" }, ...list];
    return list;
  }

  private handle(id: string, event: string, args: unknown[]): unknown {
    const grid = this.grids.get(id);
    if (!grid || this.disposed) return undefined;
    switch (event) {
      case "onselection": this.reportSelection(); return undefined;
      case "oncreateeditor": this.editingSince = performance.now(); return undefined;
      case "onbeforechange": return this.beforeChange(args[1] as HTMLElement, args[4]);
      case "onbeforeinsertrow": return this.beforeInsert(grid.ws.records.length + (args[1] as unknown[]).length, SHEET_LIMITS.rows, "filas");
      case "onbeforeinsertcolumn": return this.beforeInsert(grid.ws.headers.length + (args[1] as unknown[]).length, SHEET_LIMITS.cols, "columnas");
      case "onbeforedeleterow": case "onbeforedeletecolumn": this.readFormulas(); return undefined;
      case "oncopy": return this.copied(args[1] as [number, number, number, number], !!args[3]);
      case "oninsertrow": { const rows = args[1] as { row: number }[]; this.shift(id, "row", rows[0]!.row, rows.length); break; }
      case "oninsertcolumn": { const cols = args[1] as { column: number }[]; this.shift(id, "col", cols[0]!.column, cols.length); break; }
      case "ondeleterow": { const rows = args[1] as number[]; this.shift(id, "row", rows[0]!, -rows.length); break; }
      case "ondeletecolumn": { const cols = args[1] as number[]; this.shift(id, "col", cols[0]!, -cols.length); break; }
      case "onmoverow": this.reorder(id, "row", moved(Number(args[1]), Number(args[2]))); break;
      case "onmovecolumn": this.reorder(id, "col", moved(Number(args[1]), Number(args[2]))); break;
      case "onsort": {
        const position = new Map((args[3] as number[]).map((before, after) => [before, after]));
        this.reorder(id, "row", (y) => position.get(y) ?? y);
        break;
      }
      case "onundo": this.replay(args[1] as JssHistory | undefined, "before"); break;
      case "onredo": this.replay(args[1] as JssHistory | undefined, "after"); break;
    }
    if (REPAINT.has(event)) this.changed();
    return undefined;
  }

  private beforeInsert(next: number, max: number, what: string): false | undefined {
    if (next > max) { this.events.notice(`Una hoja admite hasta ${max.toLocaleString("en-US")} ${what}.`); return false; }
    this.readFormulas();
    return undefined;
  }

  private beforeChange(element: HTMLElement, value: unknown): unknown {
    if (typeof value !== "string") return value ?? "";
    const text = value.slice(0, SHEET_LIMITS.cell);
    // Como en Excel: teclear 15 en una celda de porcentaje es 15 %, no 1,500 %.
    return element.style.getPropertyValue(FORMAT_PROPERTY) === "porcentaje" && /^-?\d+(\.\d+)?$/.test(text) ? `${text}%` : text;
  }

  // ── Fórmulas al mover celdas ──
  private readFormulas(): void {
    this.formulas = new Map(this.sheets.map(({ id }) => {
      const cells: FormulaCell[] = [];
      this.data(id).forEach((row, y) => row.forEach((raw, x) => { if (isFormula(raw)) cells.push({ x, y, raw }); }));
      return [id, cells];
    }));
  }

  private write(id: string, { x, y, raw }: FormulaCell): void {
    const row = this.data(id)[y];
    if (row) row[x] = raw;
  }

  /**
   * jspreadsheet mueve las referencias de su propia hoja, pero ignora las fijadas
   * con `$`, las de otras hojas y las celdas borradas. Se rehace a partir de cómo
   * estaban las fórmulas antes del cambio.
   */
  private rewrite(target: string, place: (cell: FormulaCell) => { x: number; y: number } | null, change: (raw: string, own: string) => string): void {
    const done: Patch[] = [];
    for (const [id, cells] of this.formulas) for (const before of cells) {
      const at = id === target ? place(before) : before;
      if (!at) continue;
      const after = { x: at.x, y: at.y, raw: change(before.raw, this.sheet(id).name) };
      if (id !== target && after.raw === before.raw) continue;
      this.write(id, after);
      done.push({ sheet: id, before, after });
    }
    const ws = this.grids.get(target)!.ws;
    const record = ws.history[ws.historyIndex];
    if (record) this.patches.set(record, done);
    this.readFormulas();
  }

  private shift(target: string, axis: Axis, at: number, count: number): void {
    const k = axis === "row" ? "y" : "x";
    this.rewrite(target, (cell) => {
      if (count < 0 && cell[k] >= at && cell[k] < at - count) return null;
      return { x: cell.x, y: cell.y, [k]: cell[k] >= at ? cell[k] + count : cell[k] };
    }, (raw, own) => shiftFormula(raw, own, this.sheet(target).name, axis, at, count));
  }

  private reorder(target: string, axis: Axis, move: (index: number) => number): void {
    const k = axis === "row" ? "y" : "x";
    this.rewrite(target, (cell) => ({ x: cell.x, y: cell.y, [k]: move(cell[k]) }), (raw, own) => reorderFormula(raw, own, this.sheet(target).name, axis, move));
  }

  private replay(record: JssHistory | undefined, side: "before" | "after"): void {
    const patches = record && this.patches.get(record);
    for (const patch of patches ?? []) if (this.sheets.some(({ id }) => id === patch.sheet)) {
      const other = side === "before" ? patch.after : patch.before;
      if (patch.sheet === this.activeId || this.data(patch.sheet)[other.y]?.[other.x] === other.raw) this.write(patch.sheet, patch[side]);
    }
  }

  // ── Pintado ──
  private changed(): void {
    this.events.change();
    if (this.painting) return;
    this.painting = true;
    queueMicrotask(() => {
      this.painting = false;
      if (this.disposed) return;
      this.paint();
      this.reportSelection();
    });
  }

  private engine(): SpreadsheetEngine {
    return new SpreadsheetEngine(this.sheets.map(({ id, name }) => ({ name, data: this.data(id) })), this.functions);
  }

  private paint(): void {
    const grid = this.grid;
    if (!grid) return;
    this.readFormulas();
    const { ws } = grid;
    const engine = this.engine();
    const index = this.sheets.findIndex(({ id }) => id === this.activeId);
    ws.headers.forEach((header, x) => { header.dataset.letter = columnName(x); });
    ws.records.forEach((row, y) => row.forEach(({ element }, x) => {
      if (Number(element.dataset.x) !== x || Number(element.dataset.y) !== y || element.classList.contains("editor")) return;
      const raw = ws.options.data[y]?.[x];
      const type = ws.options.columns[x]?.type;
      const formula = isFormula(raw);
      if (type === "checkbox" || (!formula && (type === "dropdown" || type === "calendar"))) return;
      if (raw === "" || raw === null || raw === undefined) {
        if (element.dataset.kind) delete element.dataset.kind;
        return;
      }
      const value = engine.value(index, x, y);
      const text = displayValue(raw, value, styleFormat(element.style.getPropertyValue(FORMAT_PROPERTY)), formula);
      if (element.textContent !== text) element.textContent = text;
      const kind = value instanceof Error ? "error" : typeof value === "number" || value instanceof Date ? "number" : "text";
      if (element.dataset.kind !== kind) element.dataset.kind = kind;
    }));
    this.fitColumns();
  }

  /** Ancho con que se ve una columna: el guardado, sin pasarse de la pantalla del teléfono. */
  private shownWidth(x: number): number {
    const width = Number(this.grid!.ws.cols[x]!.colElement.getAttribute("width")) || DEFAULT_WIDTH;
    return this.phone.matches ? Math.min(width, Math.round(this.container.clientWidth * PHONE_COLUMN)) : width;
  }

  /** Con columnas más anchas que el teléfono, leer una fila obligaba a arrastrar la hoja entera. */
  private fitColumns = () => {
    if (!this.grid || !this.container.clientWidth) return;
    const { cols } = this.grid.ws;
    cols.forEach(({ colElement }, x) => { colElement.style.width = this.phone.matches ? `${this.shownWidth(x)}px` : ""; });
    const index = cols[0]?.colElement.previousElementSibling;
    if (index instanceof HTMLElement) index.style.width = this.phone.matches ? `${PHONE_INDEX_WIDTH}px` : "";
    this.applyFreeze();
  };

  /** Mueve la hoja lo mínimo para que la celda elegida se vea. */
  private reveal(): void {
    const cell = this.activeCell;
    const { ws } = this.grid ?? {};
    const box = cell && ws?.records[cell.y]?.[cell.x]?.element.getBoundingClientRect();
    if (!box?.height || !ws) return;
    const view = ws.content.getBoundingClientRect();
    const top = view.top + (ws.headers[0]?.offsetHeight ?? 0);
    if (box.top < top) ws.content.scrollTop -= top - box.top;
    else if (box.bottom > view.bottom) ws.content.scrollTop += box.bottom - view.bottom + 4;
    if (box.right < view.left + PHONE_INDEX_WIDTH + 24) ws.content.scrollLeft -= view.left + PHONE_INDEX_WIDTH - box.left;
    else if (box.left > view.right - 24) ws.content.scrollLeft += box.right - view.right;
  }

  /** Columnas fijas con `sticky`: la versión de jspreadsheet las recoloca a saltos al desplazarse. */
  private applyFreeze(): void {
    const { freeze } = this.sheet(this.activeId);
    const { ws, freezeCss, host } = this.grid!;
    const phone = this.phone.matches;
    let left = phone ? PHONE_INDEX_WIDTH : INDEX_WIDTH;
    let css = "";
    let fixed = 0;
    for (let x = 0; x < Math.min(freeze, ws.headers.length); x++) {
      const width = this.shownWidth(x);
      // En el teléfono se fijan las que quepan dejando ver el resto de la hoja.
      if (phone && left + width > this.container.clientWidth * PHONE_FROZEN + PHONE_INDEX_WIDTH) break;
      fixed++;
      css += `[data-freeze="${this.activeId}"] .jss_worksheet > * > tr > td:nth-child(${x + 2}):not(.editor){position:sticky;left:${left}px}`;
      left += width;
    }
    if (css) css += `[data-freeze="${this.activeId}"] .jss_worksheet > tbody > tr > td:nth-child(-n+${fixed + 1}):not(.editor){z-index:1}`
      + `[data-freeze="${this.activeId}"] .jss_worksheet > thead > tr > td:nth-child(-n+${fixed + 1}){z-index:4}`
      + `[data-freeze="${this.activeId}"] .jss_worksheet > * > tr > td:nth-child(${fixed + 1}){box-shadow:2px 0 0 var(--border-strong)}`;
    // El texto de una columna encogida baja de renglón: se lee completo sin arrastrar la hoja.
    ws.cols.forEach(({ colElement }, x) => {
      if (this.shownWidth(x) < Number(colElement.getAttribute("width"))) css += `[data-freeze="${this.activeId}"] .jss_worksheet > tbody > tr > td:nth-child(${x + 2}){white-space:pre-wrap;overflow-wrap:anywhere}`;
    });
    host.dataset.freeze = this.activeId;
    if (freezeCss.textContent !== css) freezeCss.textContent = css;
  }

  // ── Selección ──
  selection(): Range | null {
    const box = this.grid?.ws.selectedCell ? this.grid.ws.selectedContainer : null;
    if (!box) return null;
    const [x1, y1, x2, y2] = box.map(Number) as [number, number, number, number];
    return { x1: Math.min(x1, x2), y1: Math.min(y1, y2), x2: Math.max(x1, x2), y2: Math.max(y1, y2) };
  }

  private get activeCell(): Cell | null {
    const cell = this.grid?.ws.selectedCell;
    return cell ? { x: Number(cell[0]), y: Number(cell[1]) } : null;
  }

  /** «Siguiente» en el teclado del teléfono: baja una celda, como Enter en la computadora. */
  selectNext(): void {
    const cell = this.activeCell;
    const ws = this.grid?.ws;
    if (!cell || !ws || !ws.records[cell.y + 1]) return;
    ws.updateSelectionFromCoords(cell.x, cell.y + 1, cell.x, cell.y + 1);
    this.reveal();
  }

  private reportSelection(): void {
    const range = this.selection();
    const grid = this.grid;
    if (!range || !grid) return this.events.select(null);
    const { ws } = grid;
    const [x, y] = [Number(ws.selectedCell![0]), Number(ws.selectedCell![1])];
    const element = ws.records[y]?.[x]?.element;
    if (!element) return this.events.select(null);
    const several = range.x1 !== range.x2 || range.y1 !== range.y2;
    let summary: SelectionInfo["summary"] = null;
    if (several) {
      const engine = this.engine();
      const index = this.sheets.findIndex(({ id }) => id === this.activeId);
      let count = 0;
      let sum = 0;
      for (let row = range.y1; row <= range.y2; row++) for (let col = range.x1; col <= range.x2; col++) {
        const value = engine.value(index, col, row);
        if (typeof value === "number") { count++; sum += value; }
      }
      if (count > 0) summary = { count, sum, average: sum / count };
    }
    const column = ws.options.columns[x] ?? {};
    this.events.select({
      cell: { x, y }, range, name: several ? `${cellName(range.x1, range.y1)}:${cellName(range.x2, range.y2)}` : cellName(x, y),
      raw: String(ws.options.data[y]?.[x] ?? ""), style: this.styleOf(element), comment: element.classList.contains("jss_comments") ? element.title : "",
      merged: element.dataset.merged === "true",
      column: { title: ws.headers[x]?.title ?? "", type: (column.type ?? "text") as ColumnType, options: column.source ?? [] }, summary,
    });
  }

  /** Devuelve el teclado a la rejilla después de usar la barra. */
  focus(): void {
    const grid = this.grid;
    if (!grid) return;
    grid.element.tabIndex = -1;
    grid.element.focus({ preventScroll: true });
    this.jss.current = grid.ws;
  }

  /** El teclado de jspreadsheet escucha en todo el documento: solo se le presta mientras el foco está en la rejilla. */
  private followFocus = (event: FocusEvent) => {
    this.jss.current = event.target instanceof Node && this.grid?.host.contains(event.target) ? this.grid.ws : null;
  };
  private followPointer = (event: PointerEvent) => {
    if (event.target instanceof Node && this.grid?.host.contains(event.target)) return;
    this.closeEditor();
    this.jss.current = null;
  };
  private releaseOutside = (event: MouseEvent) => {
    const ws = this.grid?.ws;
    if (!ws || !(ws.selectedCorner || ws.resizing || ws.dragging) || (event.target instanceof Node && this.grid!.element.contains(event.target))) return;
    this.jss.current = ws;
    ws.content.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
  };
  private closeEditor(): void {
    const ws = this.grid?.ws;
    if (ws?.edition) ws.closeEditor(ws.edition[0], true);
  }

  /**
   * jspreadsheet elige la celda en cuanto el dedo la roza y la abre a medio
   * segundo: deslizar cambiaba la selección y sacaba el teclado. Se le oculta el
   * gesto y elige con el clic, que el navegador solo manda si el dedo no se movió.
   */
  private touchCell = (event: TouchEvent) => {
    event.stopPropagation();
    const cell = event.target instanceof Element ? event.target.closest("td[data-x][data-y]") : null;
    this.tapped = cell?.classList.contains("highlight-selected") ? cell : null;
  };
  /** Tocar otra celda mientras se escribe en la barra no cierra el teclado. */
  private keepKeyboard = (event: MouseEvent) => {
    const typing = document.activeElement instanceof HTMLTextAreaElement && !this.grid?.host.contains(document.activeElement);
    if (this.phone.matches && typing) event.preventDefault();
  };
  /** En el teléfono, tocar la celda ya elegida la edita. Un clic en el filtro lo abre. */
  private clickCell = (event: MouseEvent) => {
    const target = event.target instanceof HTMLElement ? event.target : null;
    const ws = this.grid?.ws;
    if (!ws || !target) return;
    if (target.classList.contains("jss_column_filter")) {
      ws.openFilter(Number(target.dataset.x));
      for (const item of target.querySelectorAll(".jdropdown-description")) {
        const words: Record<string, string> = { "(Blanks)": "(Vacías)", True: "Marcada", False: "Sin marcar" };
        // Llega escapado dos veces: «Renta &amp; venta».
        const text = new DOMParser().parseFromString(item.textContent ?? "", "text/html").body.textContent ?? "";
        item.textContent = words[text] ?? text;
      }
    } else if (this.tapped && this.tapped === target.closest("td") && !ws.edition && this.editable) {
      const type = ws.options.columns[Number((this.tapped as HTMLElement).dataset.x)]?.type ?? "text";
      if (type === "text" && this.phone.matches) this.events.editCell();
      else ws.openEditor(this.tapped as HTMLElement, false);
    }
    this.tapped = null;
    // Con el foco en la barra, el teclado es de la barra.
    if (!this.grid!.host.contains(document.activeElement) && document.activeElement instanceof HTMLTextAreaElement) this.jss.current = null;
  };

  private shortcut = (event: KeyboardEvent) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    const pressed = event.key.toLowerCase();
    const run = (action: () => void) => { event.preventDefault(); event.stopPropagation(); action(); };
    if (pressed === "s") return run(() => { this.closeEditor(); this.events.save(); });
    if (this.grid?.ws.edition || !this.editable) return;
    if (pressed === "b") return run(() => this.toggleStyle("font-weight", "bold"));
    if (pressed === "i") return run(() => this.toggleStyle("font-style", "italic"));
    if (pressed === "u") return run(() => this.toggleStyle("text-decoration", "underline"));
    if (pressed === "z" && event.shiftKey) return run(() => this.redo());
  };

  // ── Escribir ──
  private apply(cells: { x: number; y: number; value: CellRaw; style?: string }[]): void {
    const ws = this.grid?.ws;
    if (!ws || !cells.length) return;
    ws.setValue(cells.map(({ x, y, value }) => ({ x, y, value: value ?? "" })));
    const styled = cells.filter((cell) => cell.style !== undefined);
    const record = ws.history[ws.historyIndex];
    if (!styled.length || !record) return;
    // Igual que el pegado original: valores y estilos se deshacen en un solo paso.
    record.oldStyle = {};
    record.newStyle = {};
    for (const { x, y, style } of styled) {
      const element = ws.records[y]?.[x]?.element;
      if (!element) continue;
      record.oldStyle[cellName(x, y)] = element.getAttribute("style") ?? "";
      record.newStyle[cellName(x, y)] = style!;
      element.setAttribute("style", style!);
    }
  }

  setValue(cell: Cell, value: string): void {
    if (this.editable && String(this.rawAt(cell.x, cell.y) ?? "") !== value) this.apply([{ ...cell, value }]);
  }

  /** Pone la función debajo de lo seleccionado o, con una sola celda, sobre los números de arriba. */
  insertFunction(name: string): void {
    const range = this.selection();
    const ws = this.grid?.ws;
    if (!range || !ws) return this.events.notice("Selecciona primero una celda.");
    const { x1 } = range;
    let { y1, x2, y2 } = range;
    let target = { x: x1, y: y1 };
    if (x1 === x2 && y1 === y2) {
      let top = y1;
      while (top > 0 && String(ws.options.data[top - 1]?.[x1] ?? "") !== "") top--;
      if (top === y1) return this.events.notice("Selecciona los números o la celda vacía debajo de ellos.");
      [y1, y2] = [top, y1 - 1];
    } else if (y1 === y2) {
      target = { x: x2 + 1, y: y1 };
      if (target.x >= ws.headers.length) ws.insertColumn(1);
    } else {
      target = { x: x1, y: y2 + 1 };
      x2 = x1;
      if (target.y >= ws.records.length) ws.insertRow(1);
    }
    this.apply([{ ...target, value: `=${name}(${cellName(x1, y1)}:${cellName(x2, y2)})` }]);
    ws.updateSelectionFromCoords(target.x, target.y, target.x, target.y);
  }

  // ── Copiar, pegar y rellenar ──
  private rawAt(x: number, y: number): CellRaw { return this.grid?.ws.options.data[y]?.[x] ?? null; }
  private styleAt(x: number, y: number): string { return this.grid?.ws.records[y]?.[x]?.element.getAttribute("style") ?? ""; }

  private copied([x1, y1, x2, y2]: [number, number, number, number], cut: boolean): string {
    const { ws } = this.grid!;
    const rows = range(y1, y2);
    const cols = range(x1, x2);
    const shown = (x: number, y: number) => {
      if (ws.options.columns[x]?.type === "checkbox") return ws.options.data[y]?.[x] === true ? "VERDADERO" : "FALSO";
      const element = ws.records[y]![x]!.element;
      const text = Number(element.dataset.x) === x && Number(element.dataset.y) === y ? element.textContent ?? "" : "";
      return /[\t\n"]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
    };
    const text = rows.map((y) => cols.map((x) => shown(x, y)).join("\t")).join("\r\n");
    this.clip = { text, x: x1, y: y1, cut, matrix: rows.map((y) => cols.map((x) => this.rawAt(x, y))), styles: rows.map((y) => cols.map((x) => this.styleAt(x, y))) };
    // El portapapeles vacío no dispara el pegado: una celda en blanco viaja como un espacio.
    return text || " ";
  }

  private pasteEvent = (event: ClipboardEvent) => {
    if (!this.grid?.ws.selectedCell || this.grid.ws.edition) return;
    event.preventDefault();
    event.stopPropagation();
    this.pasteText(event.clipboardData?.getData("text") ?? "");
  };

  private async pasteFromMenu(): Promise<void> {
    const text = await navigator.clipboard.readText().catch(() => null);
    if (text === null) this.events.notice("El navegador no permitió leer el portapapeles. Usa Ctrl + V.");
    else this.pasteText(text);
  }

  private pasteText(text: string): void {
    const ws = this.grid?.ws;
    const target = this.selection();
    if (!ws || !target || !text || !this.editable) return;
    const plain = (value: string) => value.replace(/\r\n?/g, "\n").replace(/\n$/, "");
    const own = this.clip && plain(this.clip.text || " ") === plain(text) ? this.clip : null;
    const matrix: CellRaw[][] = own?.matrix ?? this.jss.helpers.parseCSV(plain(text), "\t");
    const [height, width] = [matrix.length, Math.max(...matrix.map((row) => row.length))];
    const [selectedRows, selectedCols] = [target.y2 - target.y1 + 1, target.x2 - target.x1 + 1];
    const rows = selectedRows % height === 0 ? selectedRows : height;
    const cols = selectedCols % width === 0 ? selectedCols : width;
    const missingRows = Math.min(target.y1 + rows, SHEET_LIMITS.rows) - ws.records.length;
    const missingCols = Math.min(target.x1 + cols, SHEET_LIMITS.cols) - ws.headers.length;
    if (missingRows > 0) ws.insertRow(missingRows);
    if (missingCols > 0) ws.insertColumn(missingCols);
    if (target.y1 + rows > SHEET_LIMITS.rows || target.x1 + cols > SHEET_LIMITS.cols) this.events.notice("Lo que pegaste no cabía completo en la hoja; se pegó lo que cupo.");
    const cells = [];
    for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
      const [x, y] = [target.x1 + col, target.y1 + row];
      if (!ws.records[y]?.[x]) continue;
      const [fromX, fromY] = [col % width, row % height];
      const raw = matrix[fromY]![fromX] ?? "";
      cells.push({
        x, y, style: own?.styles[fromY]![fromX],
        value: own && !own.cut && isFormula(raw) ? offsetFormula(raw, x - own.x - fromX, y - own.y - fromY) : raw,
      });
    }
    this.apply(cells);
    ws.updateSelectionFromCoords(target.x1, target.y1, Math.min(target.x1 + cols, ws.headers.length) - 1, Math.min(target.y1 + rows, ws.records.length) - 1);
  }

  private fillFromCorner = () => {
    const ws = this.grid?.ws;
    if (!ws?.selectedCorner || !ws.selection.length) return;
    const cells = ws.selection.map((element) => ({ x: Number(element.dataset.x), y: Number(element.dataset.y) }));
    for (const element of ws.selection) element.classList.remove("selection", "selection-left", "selection-right", "selection-top", "selection-bottom");
    ws.selection = [];
    ws.selectedCorner = false;
    this.fill(cells);
  };

  /** Doble clic en la esquina: rellena hacia abajo hasta donde llega la columna vecina. */
  private fillDown = (event: MouseEvent) => {
    if (!(event.target instanceof Element) || !event.target.classList.contains("jss_corner")) return;
    event.stopPropagation();
    const source = this.selection();
    if (!source || !this.editable) return;
    const neighbor = [source.x1 - 1, source.x2 + 1].find((x) => x >= 0 && String(this.rawAt(x, source.y2 + 1) ?? "") !== "");
    if (neighbor === undefined) return;
    let last = source.y2;
    while (String(this.rawAt(neighbor, last + 1) ?? "") !== "") last++;
    this.fill(range(source.y2 + 1, last).flatMap((y) => range(source.x1, source.x2).map((x) => ({ x, y }))));
  };

  private fill(cells: { x: number; y: number }[]): void {
    const source = this.selection();
    if (!source || !cells.length || !this.editable) return;
    const vertical = cells.every(({ x }) => x >= source.x1 && x <= source.x2);
    const length = vertical ? source.y2 - source.y1 + 1 : source.x2 - source.x1 + 1;
    this.apply(cells.map(({ x, y }) => {
      const step = vertical ? y - source.y1 : x - source.x1;
      const line = range(0, length - 1).map((index) => vertical ? this.rawAt(x, source.y1 + index) : this.rawAt(source.x1 + index, y));
      const from = ((step % length) + length) % length;
      const origin = vertical ? { x, y: source.y1 + from } : { x: source.x1 + from, y };
      const raw = line[from] ?? null;
      return { x, y, style: this.styleAt(origin.x, origin.y), value: isFormula(raw) ? offsetFormula(raw, x - origin.x, y - origin.y) : fillSeries(line, step) };
    }));
    const all = [...cells, { x: source.x1, y: source.y1 }, { x: source.x2, y: source.y2 }];
    this.grid!.ws.updateSelectionFromCoords(Math.min(...all.map(({ x }) => x)), Math.min(...all.map(({ y }) => y)), Math.max(...all.map(({ x }) => x)), Math.max(...all.map(({ y }) => y)));
  }

  // ── Barra de herramientas ──
  undo(): void { this.closeEditor(); this.grid?.ws.undo(); }
  redo(): void { this.grid?.ws.redo(); }

  setStyle(patch: Record<string, string> | ((x: number, y: number) => Record<string, string>)): void {
    const ws = this.grid?.ws;
    const box = this.selection();
    if (!ws || !box) return this.events.notice("Selecciona primero las celdas.");
    const changes: Record<string, string> = {};
    for (let y = box.y1; y <= box.y2; y++) for (let x = box.x1; x <= box.x2; x++) {
      const element = ws.records[y]![x]!.element;
      if (Number(element.dataset.x) !== x || Number(element.dataset.y) !== y) continue;
      // `setStyle` alterna: repetir el valor vigente lo quitaría.
      const parts = Object.entries(typeof patch === "function" ? patch(x, y) : patch)
        .filter(([property, value]) => element.style.getPropertyValue(property) !== normalized(property, value));
      if (parts.length) changes[cellName(x, y)] = parts.map(([property, value]) => `${property}:${value}`).join(";");
    }
    if (Object.keys(changes).length) ws.setStyle(changes);
  }

  toggleStyle(property: string, value: string): void {
    const cell = this.grid?.ws.selectedCell;
    if (!cell) return this.events.notice("Selecciona primero las celdas.");
    const current = this.grid!.ws.records[Number(cell[1])]![Number(cell[0])]!.element.style.getPropertyValue(property);
    this.setStyle({ [property]: current === value ? "" : value });
  }

  setBorders(kind: "all" | "outer" | "none"): void {
    const box = this.selection();
    if (!box) return this.events.notice("Selecciona primero las celdas.");
    const line = "1px solid rgb(115, 115, 115)";
    this.setStyle((x, y) => kind === "none" ? EMPTY_BORDERS : {
      ...(kind === "all" || y === box.y1 ? { "border-top": line } : {}), ...(kind === "all" || y === box.y2 ? { "border-bottom": line } : {}),
      ...(kind === "all" || x === box.x1 ? { "border-left": line } : {}), ...(kind === "all" || x === box.x2 ? { "border-right": line } : {}),
    });
  }

  clearFormat(): void {
    this.setStyle({ ...Object.fromEntries(STYLE_PROPERTIES.map((property) => [property, ""])), "text-align": DEFAULT_ALIGN });
  }

  toggleMerge(): void {
    const ws = this.grid?.ws;
    const box = this.selection();
    if (!ws || !box) return this.events.notice("Selecciona primero las celdas.");
    const name = cellName(box.x1, box.y1);
    if (ws.getMerge()[name]) return ws.removeMerge(name);
    const filled = range(box.y1, box.y2).flatMap((y) => range(box.x1, box.x2).filter((x) => String(this.rawAt(x, y) ?? "") !== "")).length;
    ws.setMerge(name, box.x2 - box.x1 + 1, box.y2 - box.y1 + 1);
    if (filled > 1) this.events.notice("Al combinar solo queda el valor de la primera celda. Con Deshacer recuperas los demás.");
  }

  insert(axis: Axis): void {
    const box = this.selection();
    if (!box) return this.events.notice("Selecciona primero una celda.");
    if (axis === "row") this.grid!.ws.insertRow(box.y2 - box.y1 + 1, box.y1, true);
    else this.grid!.ws.insertColumn(box.x2 - box.x1 + 1, box.x1, true);
  }

  remove(axis: Axis): void {
    const box = this.selection();
    if (!box) return this.events.notice("Selecciona primero una celda.");
    if (axis === "row") this.grid!.ws.deleteRow(box.y1, box.y2 - box.y1 + 1);
    else this.grid!.ws.deleteColumn(box.x1, box.x2 - box.x1 + 1);
  }

  sort(descending: boolean): void {
    const box = this.selection();
    if (!box) return this.events.notice("Selecciona una celda de la columna que quieres ordenar.");
    const totals = this.data(this.activeId).some((row) => { const raw = row[box.x1]; return isFormula(raw) && raw.includes(":"); });
    this.grid!.ws.orderBy(box.x1, descending ? 1 : 0);
    if (totals) this.events.notice("Se ordenó toda la hoja, también la fila de totales. Si no lo querías, usa Deshacer.");
  }

  search(query: string): void { this.grid?.ws.search(query); }

  get filters(): boolean { return this.sheet(this.activeId).filters; }
  toggleFilters(): void { this.remount({ filters: !this.filters }); }

  get freeze(): number { return this.sheet(this.activeId).freeze; }
  toggleFreeze(): void {
    const box = this.selection();
    const sheet = this.sheet(this.activeId);
    if (!sheet.freeze && !box) return this.events.notice("Selecciona una celda de la última columna que quieres dejar fija.");
    sheet.freeze = sheet.freeze ? 0 : Math.min(10, box!.x2 + 1);
    this.applyFreeze();
    this.events.sheets();
    this.events.change();
  }

  setComment(text: string): void {
    const cell = this.grid?.ws.selectedCell;
    if (cell) this.grid!.ws.setComments(cellName(Number(cell[0]), Number(cell[1])), text.trim().slice(0, SHEET_LIMITS.comment));
  }

  setColumn(next: { title: string; type: ColumnType; options: string[] }): void {
    const box = this.selection();
    if (!box) return;
    const sheet = this.snapshot(this.activeId);
    const columns = Array.from({ length: sheet.cols }, (_, x) => ({ ...sheet.columns[x] }));
    const { title: _title, type: _type, options: _options, ...rest } = columns[box.x1]!;
    columns[box.x1] = {
      ...rest, ...(next.title.trim() ? { title: next.title.trim() } : {}),
      ...(next.type === "text" ? {} : { type: next.type }), ...(next.type === "dropdown" ? { options: next.options } : {}),
    };
    const data = next.type === "checkbox"
      ? sheet.data.map((row) => row.map((raw, x) => x !== box.x1 || raw === null ? raw : raw === true || /^(true|verdadero|sí|si|x|1)$/i.test(String(raw))))
      : sheet.data;
    this.remount({ columns, data });
  }

  /** Matriz de lo que se ve, para CSV. */
  shown(): string[][] {
    const { data, columns, cols, styles } = this.snapshot(this.activeId);
    const engine = this.engine();
    const index = this.sheets.findIndex(({ id }) => id === this.activeId);
    const width = Math.max(1, ...data.map((row) => row.length), ...columns.map((column, x) => column.title ? x + 1 : 0));
    const rows = data.map((row, y) => range(0, Math.min(width, cols) - 1).map((x) => {
      const raw = row[x] ?? null;
      const value = engine.value(index, x, y);
      return value instanceof Error ? errorText(value) : displayValue(raw, value, styleFormat(parseStyle(styles[cellName(x, y)] ?? "")[FORMAT_PROPERTY]), isFormula(raw));
    }));
    return columns.some((column) => column.title) ? [range(0, width - 1).map((x) => columns[x]?.title ?? ""), ...rows] : rows;
  }
}

const range = (from: number, to: number) => Array.from({ length: Math.max(0, to - from + 1) }, (_, index) => from + index);

/** A dónde va cada fila o columna cuando la `from` pasa a la posición `to`. */
const moved = (from: number, to: number) => (index: number) =>
  index === from ? to : from < to && index > from && index <= to ? index - 1 : from > to && index >= to && index < from ? index + 1 : index;

/** El navegador reescribe colores y bordes: se compara contra su versión. */
function normalized(property: string, value: string): string {
  if (!value) return "";
  const probe = document.createElement("i");
  probe.style.setProperty(property, value);
  return probe.style.getPropertyValue(property);
}
