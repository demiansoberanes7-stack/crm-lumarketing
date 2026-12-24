import { z } from "zod";
import { NUMBER_FORMATS, type NumberFormat } from "./format";
import { parseCellName } from "./refs";

/** Contenido de un archivo del módulo Hojas de cálculo, tal como se guarda. */
export const SHEET_LIMITS = {
  sheets: 20, rows: 2000, cols: 78, cell: 5000, name: 80, sheetName: 40, title: 80, options: 50, comment: 1000, bytes: 4_000_000,
} as const;

export const VISIBILITIES = ["private", "team_view", "team_edit"] as const;
export type SpreadsheetVisibility = (typeof VISIBILITIES)[number];
export const VISIBILITY_LABELS: Record<SpreadsheetVisibility, string> = {
  private: "Solo yo y administración", team_view: "Todo el equipo puede ver", team_edit: "Todo el equipo puede editar",
};

export const COLUMN_TYPES = ["text", "calendar", "dropdown", "checkbox"] as const;
export type ColumnType = (typeof COLUMN_TYPES)[number];
export const COLUMN_TYPE_LABELS: Record<ColumnType, string> = {
  text: "Texto, números y fórmulas", calendar: "Fecha con calendario", dropdown: "Lista de opciones", checkbox: "Casilla",
};

/**
 * El formato numérico viaja en el estilo de la celda, dentro de una propiedad
 * CSS sin efecto visual. Así jspreadsheet lo mueve, lo copia, lo ordena y lo
 * deshace junto con la negrita y el color, sin llevar una segunda contabilidad.
 */
export const FORMAT_PROPERTY = "container-name";

const COLOR = String.raw`(?:#[0-9a-f]{3,8}|rgba?\([\d.,\s%]{3,40}\)|[a-z]{3,20})`;
const BORDER = new RegExp(`^(?:[1-5]px (?:solid|dotted|dashed|double)(?: ${COLOR})?)$`, "i");
export const FONTS = ["Verdana", "Arial", "Courier New"] as const;
/** Lista blanca: nada de `url(...)`, posiciones ni propiedades que saquen contenido de la celda. */
const STYLE_RULES: Record<string, RegExp> = {
  "font-weight": /^bold$/, "font-style": /^italic$/, "text-decoration": /^(?:underline|line-through)$/,
  "font-size": /^(?:[89]|[1-3]\d)px$/, "font-family": /^"?(?:Verdana|Arial|Courier New)"?$/,
  color: new RegExp(`^${COLOR}$`, "i"), "background-color": new RegExp(`^${COLOR}$`, "i"),
  "text-align": /^(?:left|center|right)$/, "vertical-align": /^(?:top|middle|bottom)$/, "white-space": /^pre-wrap$/,
  "border-top": BORDER, "border-right": BORDER, "border-bottom": BORDER, "border-left": BORDER,
  [FORMAT_PROPERTY]: new RegExp(`^(?:${NUMBER_FORMATS.filter((format) => format !== "auto").join("|")})$`),
};
export const STYLE_PROPERTIES = Object.keys(STYLE_RULES);

export function parseStyle(style: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const part of style.split(";")) {
    const colon = part.indexOf(":");
    const property = part.slice(0, colon).trim().toLowerCase();
    const value = part.slice(colon + 1).trim();
    if (colon > 0 && Object.hasOwn(STYLE_RULES, property) && STYLE_RULES[property]!.test(value)) result[property] = value;
  }
  return result;
}

export const cleanStyle = (style: string) => Object.entries(parseStyle(style)).map(([property, value]) => `${property}: ${value}`).join("; ");
export const styleFormat = (value: string | undefined): NumberFormat => NUMBER_FORMATS.find((format) => format === value) ?? "auto";

const cell = z.string().refine((name) => parseCellName(name) !== null, "Celda inválida");
const sheetName = z.string().trim().min(1).max(SHEET_LIMITS.sheetName).refine((name) => !/[[\]*?/\\:!]/.test(name), "El nombre de una hoja no lleva [ ] * ? / \\ : !");

const columnSchema = z.object({
  width: z.number().int().min(20).max(1200).optional(),
  title: z.string().max(SHEET_LIMITS.title).optional(),
  type: z.enum(COLUMN_TYPES).optional(),
  options: z.array(z.string().trim().min(1).max(80)).max(SHEET_LIMITS.options).optional(),
});

export const worksheetSchema = z.object({
  id: z.string().regex(/^[a-z0-9]{1,24}$/),
  name: sheetName,
  rows: z.number().int().min(1).max(SHEET_LIMITS.rows),
  cols: z.number().int().min(1).max(SHEET_LIMITS.cols),
  /** Sin las celdas vacías del final: `rows` y `cols` dicen el tamaño real. */
  data: z.array(z.array(z.union([z.string().max(SHEET_LIMITS.cell), z.number(), z.boolean(), z.null()])).max(SHEET_LIMITS.cols)).max(SHEET_LIMITS.rows),
  columns: z.array(columnSchema).max(SHEET_LIMITS.cols),
  heights: z.record(z.string().regex(/^\d{1,4}$/), z.number().int().min(10).max(1000)),
  merges: z.record(cell, z.tuple([z.number().int().min(1).max(SHEET_LIMITS.cols), z.number().int().min(1).max(SHEET_LIMITS.rows)])),
  comments: z.record(cell, z.string().max(SHEET_LIMITS.comment)),
  styles: z.record(cell, z.string().max(800).transform(cleanStyle)),
  freeze: z.number().int().min(0).max(10),
  filters: z.boolean(),
});

export const spreadsheetContentSchema = z.object({ sheets: z.array(worksheetSchema).min(1).max(SHEET_LIMITS.sheets) })
  .refine(({ sheets }) => new Set(sheets.map((sheet) => sheet.name.toLowerCase())).size === sheets.length, "Hay dos hojas con el mismo nombre");

export type SheetColumn = z.infer<typeof columnSchema>;
export type Worksheet = z.infer<typeof worksheetSchema>;
export type SpreadsheetContent = z.infer<typeof spreadsheetContentSchema>;
export type CellRaw = Worksheet["data"][number][number];

export type SpreadsheetSummary = {
  id: string; name: string; visibility: SpreadsheetVisibility; sheets: string[];
  ownerId: string | null; ownerName: string | null; updatedAt: string; updatedByName: string | null;
  canEdit: boolean; canManage: boolean;
};
export type SpreadsheetFile = SpreadsheetSummary & { version: number; content: SpreadsheetContent };

export const newSheetId = () => Math.random().toString(36).slice(2, 12);

export function emptyWorksheet(name: string, patch: Partial<Worksheet> = {}): Worksheet {
  return { id: newSheetId(), name, rows: 50, cols: 12, data: [], columns: [], heights: {}, merges: {}, comments: {}, styles: {}, freeze: 0, filters: false, ...patch };
}

/** «Hoja 1», «Hoja 2»… o el nombre pedido, sin repetir ninguno del archivo. */
export function freeSheetName(taken: string[], wanted?: string): string {
  const used = new Set(taken.map((name) => name.toLowerCase()));
  const base = (wanted ?? "").replace(/[[\]*?/\\:!]/g, " ").replace(/\s+/g, " ").trim().slice(0, SHEET_LIMITS.sheetName);
  if (base && !used.has(base.toLowerCase())) return base;
  for (let n = base ? 2 : 1; ; n++) {
    const suffix = base ? ` ${n}` : `Hoja ${n}`;
    const name = `${base.slice(0, SHEET_LIMITS.sheetName - suffix.length)}${suffix}`;
    if (!used.has(name.toLowerCase())) return name;
  }
}

/** Quita filas y celdas vacías del final para no guardar relleno. */
export function trimData(data: readonly (readonly unknown[])[]): CellRaw[][] {
  const rows = data.map((row) => {
    const cells = Array.from(row, (value): CellRaw => value === "" || value === undefined || value === null ? null
      : typeof value === "number" || typeof value === "boolean" ? value : String(value).replaceAll("\u0000", "").slice(0, SHEET_LIMITS.cell));
    while (cells.length && cells[cells.length - 1] === null) cells.pop();
    return cells;
  });
  while (rows.length && !rows[rows.length - 1]!.length) rows.pop();
  return rows;
}
