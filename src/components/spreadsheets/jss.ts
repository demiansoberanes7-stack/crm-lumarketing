import type { CellRaw } from "@/lib/spreadsheet/model";

/** La parte de jspreadsheet CE 5 que usa el módulo. Sus tipos publicados no cubren el estado interno. */
export type JssRecord = { element: HTMLTableCellElement; x: number; y: number };
export type JssHistory = { action: string; newStyle?: Record<string, string>; oldStyle?: Record<string, string> };
export type JssColumn = { width?: number | string; title?: string; type?: string; source?: string[]; options?: { format: string } };
export type JssWorksheet = {
  options: { data: CellRaw[][]; columns: JssColumn[]; mergeCells?: Record<string, [number, number, unknown[]]>; editable?: boolean };
  records: JssRecord[][];
  rows: { element: HTMLTableRowElement }[];
  headers: HTMLTableCellElement[];
  cols: { colElement: HTMLElement }[];
  content: HTMLDivElement;
  history: JssHistory[];
  historyIndex: number;
  edition: [HTMLElement, string, string, string] | null;
  selectedCell: (number | string)[] | null;
  selectedContainer: (number | string)[] | null;
  highlighted: JssRecord[] | null;
  selectedCorner?: boolean;
  resizing?: unknown;
  dragging?: unknown;
  selection: HTMLElement[];
  setValue(cells: { x: number; y: number; value: CellRaw }[]): void;
  setStyle(styles: Record<string, string>): void;
  setHeader(column: number, title: string): void;
  setComments(cell: string, comment: string): void;
  setMerge(cell: string, cols: number, rows: number): void;
  removeMerge(cell: string): void;
  getMerge(): Record<string, [number, number]>;
  insertRow(count: number, at?: number, before?: boolean): void;
  insertColumn(count: number, at?: number, before?: boolean): void;
  deleteRow(at: number, count: number): void;
  deleteColumn(at: number, count: number): void;
  orderBy(column: number, descending: 0 | 1): void;
  search(query: string): void;
  openFilter(column: number): void;
  openEditor(cell: HTMLElement, empty: boolean): void;
  closeEditor(cell: HTMLElement, save: boolean): void;
  updateSelectionFromCoords(x1: number, y1: number, x2: number, y2: number): void;
  copy(cut?: boolean): void;
  undo(): void;
  redo(): void;
};
export type JssMenuItem = { title?: string; type?: string; shortcut?: string; onclick?: () => void };
export type Jss = {
  (element: HTMLElement, options: Record<string, unknown>): JssWorksheet[];
  current: JssWorksheet | null;
  destroy(element: HTMLElement, events?: boolean): void;
  setDictionary(words: Record<string, string>): void;
  helpers: { parseCSV(text: string, delimiter: string): string[][] };
};

export const DICTIONARY: Record<string, string> = {
  "Insert a new column before": "Insertar columna a la izquierda", "Insert a new column after": "Insertar columna a la derecha",
  "Delete selected columns": "Eliminar columnas", "Order ascending": "Ordenar de menor a mayor", "Order descending": "Ordenar de mayor a menor",
  "Insert a new row before": "Insertar fila arriba", "Insert a new row after": "Insertar fila abajo", "Delete selected rows": "Eliminar filas",
  Copy: "Copiar", Paste: "Pegar", Search: "Buscar",
  "Are you sure to delete the selected rows?": "¿Eliminar las filas seleccionadas?",
  "Are you sure to delete the selected columns?": "¿Eliminar las columnas seleccionadas?",
  "This action will destroy any existing merged cells. Are you sure?": "Esto separa todas las celdas combinadas de la hoja. ¿Continuar?",
  "This action will clear your search results. Are you sure?": "Esto quita la búsqueda o el filtro activo. ¿Continuar?",
  "There is a conflict with another merged cell": "La selección toca otra celda combinada",
  "Invalid merged properties": "Selecciona al menos dos celdas para combinar", "Cell already merged": "Esa celda ya está combinada",
  "No cells selected": "Selecciona primero las celdas", "No records found": "Sin resultados",
  January: "Enero", February: "Febrero", March: "Marzo", April: "Abril", May: "Mayo", June: "Junio", July: "Julio", August: "Agosto",
  September: "Septiembre", October: "Octubre", November: "Noviembre", December: "Diciembre",
  Sunday: "Domingo", Monday: "Lunes", Tuesday: "Martes", Wednesday: "Miércoles", Thursday: "Jueves", Friday: "Viernes", Saturday: "Sábado",
  Done: "Listo", Reset: "Borrar", Update: "Actualizar",
};
