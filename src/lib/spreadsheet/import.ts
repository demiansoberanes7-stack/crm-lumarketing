import { emptyWorksheet, freeSheetName, SHEET_LIMITS, trimData, type SpreadsheetContent } from "./model";

/** Convierte tablas leídas de un archivo en un libro, y dice si algo quedó fuera por tamaño. */
export function workbookFromTables(tables: { name: string; rows: readonly (readonly unknown[])[] }[]): { content: SpreadsheetContent; cut: boolean } {
  let cut = tables.length > SHEET_LIMITS.sheets;
  const names: string[] = [];
  const sheets = tables.slice(0, SHEET_LIMITS.sheets).map(({ name, rows }) => {
    const free = freeSheetName(names, name);
    names.push(free);
    const cells = trimData(rows.map((row) => row.map((value) => value instanceof Date ? dateText(value) : value)));
    const width = Math.max(0, ...cells.map((row) => row.length));
    if (cells.length > SHEET_LIMITS.rows || width > SHEET_LIMITS.cols) cut = true;
    const data = cells.slice(0, SHEET_LIMITS.rows).map((row) => row.slice(0, SHEET_LIMITS.cols));
    return emptyWorksheet(free, {
      data, rows: Math.min(SHEET_LIMITS.rows, Math.max(50, data.length + 20)), cols: Math.min(SHEET_LIMITS.cols, Math.max(12, width + 2)),
    });
  });
  return { content: { sheets: sheets.length ? sheets : [emptyWorksheet("Hoja 1")] }, cut };
}

/** read-excel-file entrega las fechas a medianoche UTC. */
function dateText(date: Date): string {
  const [year, month, day] = date.toISOString().slice(0, 10).split("-");
  return `${day}/${month}/${year}`;
}

/** Filas de un CSV tal cual, con las vacías: su posición importa en una hoja. */
export function parseCsvTable(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, "");
  const first = clean.split(/\r?\n/, 1)[0] ?? "";
  const separator = [",", ";", "\t"].map((mark) => ({ mark, count: first.split(mark).length })).sort((a, b) => b.count - a.count)[0]!.mark;
  const rows: string[][] = [[]];
  let cell = "";
  let quoted = false;
  const push = () => { rows[rows.length - 1]!.push(cell); cell = ""; };
  for (let i = 0; i < clean.length; i++) {
    const char = clean[i]!;
    if (quoted) {
      if (char !== '"') cell += char;
      else if (clean[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (char === '"' && cell === "") quoted = true;
    else if (char === separator) push();
    else if (char === "\n") { push(); rows.push([]); }
    else if (char !== "\r" || clean[i + 1] !== "\n") cell += char === "\r" ? " " : char;
  }
  push();
  return rows;
}
