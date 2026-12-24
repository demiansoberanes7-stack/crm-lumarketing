import { strToU8, zipSync, type Zippable } from "fflate";
import { dateSerial, errorText, SpreadsheetEngine, type FunctionTable } from "./engine";
import { type NumberFormat } from "./format";
import { canonicalFunction } from "./functions";
import { FORMAT_PROPERTY, freeSheetName, parseStyle, styleFormat, type SpreadsheetContent, type Worksheet } from "./model";
import { cellName, columnName, isFormula, parseCellName, renameSheetInFormula, shiftFormula, tokenize } from "./refs";

/**
 * Libro de Excel con fórmulas vivas, estilos y anchos. Los títulos de columna
 * pasan a ser la primera fila, así que las referencias bajan una fila con ellos.
 */
const EXCEL_NAME = 31;
/** Funciones posteriores a Excel 2007: sin el prefijo, Excel las muestra como #¿NOMBRE?. */
const NEWER = new Set(["IFS", "SWITCH", "MAXIFS", "MINIFS", "TEXTJOIN", "CONCAT", "XLOOKUP", "IFNA", "DAYS", "XOR", "NUMBERVALUE", "ISOWEEKNUM"]);

const xml = (text: string) => text.replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, "")
  .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE = "http://schemas.openxmlformats.org/package/2006";

/** `=SUMA(A1;B1)` → `SUM(A1,B1)`, que es como Excel lo guarda en cualquier idioma. */
export function excelFormula(formula: string): string | null {
  let tokens;
  try { tokens = tokenize(formula.slice(1)); } catch { return null; }
  return tokens.map((token) => {
    if (token.type === "op" && token.text === ";") return ",";
    if (token.type === "error") return token.text === "#N/D" ? "#N/A" : token.text;
    if (token.type !== "name") return token.text;
    const name = canonicalFunction(token.text);
    return NEWER.has(name) || name.includes(".") ? `_xlfn.${name}` : name;
  }).join("");
}

function argb(color: string | undefined): string | null {
  const hex = /^#([0-9a-f]{6})$/i.exec(color ?? "");
  if (hex) return `FF${hex[1]!.toUpperCase()}`;
  const rgb = /^rgba?\((\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(color ?? "");
  return rgb ? `FF${rgb.slice(1, 4).map((part) => Number(part).toString(16).padStart(2, "0")).join("").toUpperCase()}` : null;
}

/** Junta estilos repetidos y devuelve el índice que pide cada celda. */
class Styles {
  private readonly fonts = ['<font><sz val="11"/><name val="Calibri"/></font>'];
  private readonly fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
  private readonly borders = ["<border><left/><right/><top/><bottom/></border>"];
  private readonly formats: string[] = [];
  private readonly cells = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];

  private index(list: string[], item: string): number {
    const at = list.indexOf(item);
    return at >= 0 ? at : list.push(item) - 1;
  }

  id(style: Record<string, string>, format: string): number {
    const color = argb(style.color);
    const size = style["font-size"] ? Math.round(parseInt(style["font-size"], 10) * 0.75 * 2) / 2 : 11;
    const font = this.index(this.fonts, `<font>${style["font-weight"] ? "<b/>" : ""}${style["font-style"] ? "<i/>" : ""}${style["text-decoration"] === "line-through" ? "<strike/>" : ""}${style["text-decoration"] === "underline" ? "<u/>" : ""}<sz val="${size}"/>${color ? `<color rgb="${color}"/>` : ""}<name val="${xml((style["font-family"] ?? "Calibri").replaceAll('"', ""))}"/></font>`);
    const background = argb(style["background-color"]);
    const fill = background ? this.index(this.fills, `<fill><patternFill patternType="solid"><fgColor rgb="${background}"/></patternFill></fill>`) : 0;
    const border = this.index(this.borders, `<border>${["left", "right", "top", "bottom"].map((side) => {
      const line = style[`border-${side}`];
      return line ? `<${side} style="${/double/.test(line) ? "double" : /dashed/.test(line) ? "dashed" : /dotted/.test(line) ? "dotted" : "thin"}"><color rgb="${argb(/(?:#|rgb).*$/.exec(line)?.[0]) ?? "FF737373"}"/></${side}>` : `<${side}/>`;
    }).join("")}</border>`);
    const numberFormat = format === "General" ? 0 : format === "@" ? 49 : 164 + this.index(this.formats, format);
    const vertical = { top: "top", middle: "center", bottom: "bottom" }[style["vertical-align"] ?? ""];
    const align = [style["text-align"] ? `horizontal="${style["text-align"]}"` : "", vertical ? `vertical="${vertical}"` : "", style["white-space"] ? 'wrapText="1"' : ""].filter(Boolean).join(" ");
    return this.index(this.cells, `<xf numFmtId="${numberFormat}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"${align ? ` applyAlignment="1"><alignment ${align}/></xf>` : "/>"}`);
  }

  xml(): string {
    const list = (tag: string, items: string[]) => items.length ? `<${tag} count="${items.length}">${items.join("")}</${tag}>` : "";
    return `${HEAD}<styleSheet xmlns="${MAIN}">${list("numFmts", this.formats.map((code, index) => `<numFmt numFmtId="${164 + index}" formatCode="${xml(code)}"/>`))}${list("fonts", this.fonts)}${list("fills", this.fills)}${list("borders", this.borders)}<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>${list("cellXfs", this.cells)}<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  }
}

function numberFormat(raw: unknown, value: number, format: NumberFormat): string {
  if (format === "moneda") return '"$"#,##0.00';
  if (format === "numero") return "#,##0.00";
  if (format === "texto") return "General";
  const text = String(raw).trim();
  if (format === "porcentaje" || (!isFormula(raw) && text.endsWith("%"))) return Number.isInteger(Number((value * 100).toFixed(6))) ? "0%" : "0.00%";
  if (isFormula(raw)) return Number.isInteger(value) ? "#,##0" : "#,##0.00";
  if (text.startsWith("$")) return Number.isInteger(value) ? '"$"#,##0' : '"$"#,##0.00';
  if (/^(19|20)\d{2}$/.test(text) || /^\d{10,}$/.test(text)) return "0";
  const decimals = Math.min(text.split(".")[1]?.length ?? 0, 10);
  return decimals ? `#,##0.${"0".repeat(decimals)}` : "#,##0";
}

export function writeXlsx(content: SpreadsheetContent, functions: FunctionTable): Uint8Array {
  const names: string[] = [];
  for (const { name } of content.sheets) names.push(name.length <= EXCEL_NAME && !names.some((other) => other.toLowerCase() === name.toLowerCase()) ? name : freeSheetName(names, name.slice(0, EXCEL_NAME - 3)));
  const titled = content.sheets.map((sheet) => sheet.columns.some((column) => column.title));
  const engine = new SpreadsheetEngine(content.sheets, functions);
  const styles = new Styles();

  const translate = (formula: string, own: string) => {
    let text = formula;
    content.sheets.forEach((sheet, index) => { if (titled[index]) text = shiftFormula(text, own, sheet.name, "row", 0, 1); });
    content.sheets.forEach((sheet, index) => { if (names[index] !== sheet.name) text = renameSheetInFormula(text, sheet.name, names[index]!); });
    return excelFormula(text);
  };

  const sheetXml = (sheet: Worksheet, index: number): string => {
    const top = titled[index] ? 1 : 0;
    const styled = new Map(Object.entries(sheet.styles).map(([name, style]) => [name, parseStyle(style)]));
    const width = Math.max(sheet.data.reduce((max, row) => Math.max(max, row.length), 0), sheet.columns.length, ...[...styled.keys()].map((name) => parseCellName(name)![0] + 1), 1);
    const height = Math.max(sheet.data.length, ...[...styled.keys()].map((name) => parseCellName(name)![1] + 1), ...Object.keys(sheet.heights).map((row) => Number(row) + 1), 0);
    const rows: string[] = [];
    const text = (at: string, style: number, value: string) => `<c r="${at}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
    if (top) {
      const header = styles.id({ "font-weight": "bold", "background-color": "#f0f0f3", "border-bottom": "1px solid #737373", "vertical-align": "middle", "white-space": "pre-wrap" }, "General");
      rows.push(`<row r="1">${sheet.columns.map((column, x) => column.title ? text(cellName(x, 0), header, column.title) : "").join("")}</row>`);
    }
    for (let y = 0; y < height; y++) {
      const cells: string[] = [];
      for (let x = 0; x < width; x++) {
        const raw = sheet.data[y]?.[x] ?? null;
        const style = styled.get(cellName(x, y)) ?? {};
        if (raw === null && !Object.keys(style).length) continue;
        const at = cellName(x, y + top);
        const format = styleFormat(style[FORMAT_PROPERTY]);
        const value = raw === null ? null : engine.value(index, x, y);
        const code = value instanceof Date ? "dd/mm/yyyy" : typeof value === "number" ? numberFormat(raw, value, format) : format === "texto" ? "@" : "General";
        const id = styles.id(style, code);
        const formula = isFormula(raw) ? translate(raw, sheet.name) : null;
        if (value === null) cells.push(`<c r="${at}" s="${id}"/>`);
        else if (isFormula(raw) && formula === null) cells.push(text(at, id, raw));
        else if (formula === null && format === "texto" && typeof raw === "string") cells.push(text(at, id, raw));
        else if (value instanceof Error) cells.push(formula ? `<c r="${at}" s="${id}"><f>${xml(formula)}</f></c>` : text(at, id, errorText(value)));
        else {
          const f = formula ? `<f>${xml(formula)}</f>` : "";
          if (typeof value === "number") cells.push(`<c r="${at}" s="${id}">${f}<v>${value}</v></c>`);
          else if (value instanceof Date) cells.push(`<c r="${at}" s="${id}">${f}<v>${dateSerial(value)}</v></c>`);
          else if (typeof value === "boolean") cells.push(`<c r="${at}" s="${id}" t="b">${f}<v>${value ? 1 : 0}</v></c>`);
          else cells.push(f ? `<c r="${at}" s="${id}" t="str">${f}<v>${xml(value)}</v></c>` : text(at, id, value));
        }
      }
      const tall = sheet.heights[String(y)];
      if (cells.length || tall) rows.push(`<row r="${y + top + 1}"${tall ? ` ht="${tall * 0.75}" customHeight="1"` : ""}>${cells.join("")}</row>`);
    }
    const columns = Array.from({ length: Math.max(width, 1) }, (_, x) => `<col min="${x + 1}" max="${x + 1}" width="${((sheet.columns[x]?.width ?? 120) / 7).toFixed(2)}" customWidth="1"/>`).join("");
    const pane = top || sheet.freeze ? `<pane${sheet.freeze ? ` xSplit="${sheet.freeze}"` : ""}${top ? ' ySplit="1"' : ""} topLeftCell="${cellName(sheet.freeze, top)}" activePane="${sheet.freeze && top ? "bottomRight" : top ? "bottomLeft" : "topRight"}" state="frozen"/>` : "";
    const merges = Object.entries(sheet.merges).map(([name, [cols, count]]) => { const [x, y] = parseCellName(name)!; return `<mergeCell ref="${cellName(x, y + top)}:${cellName(x + cols - 1, y + top + count - 1)}"/>`; });
    const lists = sheet.columns.flatMap((column, x) => {
      const options = column.options?.map((option) => option.replaceAll('"', "'")).join(",") ?? "";
      // Excel limita la lista escrita a 255 caracteres y separa por comas.
      if (column.type !== "dropdown" || !options || options.length > 255 || column.options!.some((option) => option.includes(","))) return [];
      return [`<dataValidation type="list" allowBlank="1" sqref="${columnName(x)}${top + 1}:${columnName(x)}${sheet.rows + top}"><formula1>"${xml(options)}"</formula1></dataValidation>`];
    });
    const filter = sheet.filters && top ? `<autoFilter ref="A1:${cellName(width - 1, Math.max(height, 1))}"/>` : "";
    return `${HEAD}<worksheet xmlns="${MAIN}"><sheetViews><sheetView workbookViewId="0">${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>${columns}</cols><sheetData>${rows.join("")}</sheetData>${filter}${merges.length ? `<mergeCells count="${merges.length}">${merges.join("")}</mergeCells>` : ""}${lists.length ? `<dataValidations count="${lists.length}">${lists.join("")}</dataValidations>` : ""}</worksheet>`;
  };

  const sheets = content.sheets.map(sheetXml);
  const files: Record<string, string> = {
    "[Content_Types].xml": `${HEAD}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`,
    "_rels/.rels": `${HEAD}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets>${names.map((name, index) => `<sheet name="${xml(name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join("")}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`,
    "xl/_rels/workbook.xml.rels": `${HEAD}<Relationships xmlns="${PACKAGE}/relationships">${sheets.map((_, index) => `<Relationship Id="rId${index + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
    "xl/styles.xml": styles.xml(),
    ...Object.fromEntries(sheets.map((sheet, index) => [`xl/worksheets/sheet${index + 1}.xml`, sheet])),
  };
  return zipSync(Object.fromEntries(Object.entries(files).map(([path, text]) => [path, strToU8(text)])) as Zippable);
}
