import * as functions from "@formulajs/formulajs";
import readXlsxFile from "read-excel-file/node";
import { describe, expect, it } from "vitest";
import { SpreadsheetEngine } from "@/lib/spreadsheet/engine";
import { fillSeries } from "@/lib/spreadsheet/fill";
import { parseCsvTable, workbookFromTables } from "@/lib/spreadsheet/import";
import { emptyWorksheet, SHEET_LIMITS, spreadsheetContentSchema } from "@/lib/spreadsheet/model";
import { isFormula } from "@/lib/spreadsheet/refs";
import { TEMPLATES } from "@/lib/spreadsheet/templates";
import { excelFormula, writeXlsx } from "@/lib/spreadsheet/xlsx";

describe("plantillas", () => {
  it.each(TEMPLATES.map((template) => [template.name, template] as const))("%s es válida y no muestra errores estando vacía", (_name, template) => {
    const { sheets } = spreadsheetContentSchema.parse(template.build());
    const engine = new SpreadsheetEngine(sheets, functions);
    sheets.forEach((sheet, index) => sheet.data.forEach((row, y) => row.forEach((raw, x) => {
      if (isFormula(raw)) expect(engine.value(index, x, y), `${sheet.name} ${x},${y}: ${raw}`).not.toBeInstanceOf(Error);
    })));
  });

  it("el presupuesto de campañas resume por canal", () => {
    const { sheets } = TEMPLATES.find(({ id }) => id === "campanas")!.build();
    Object.assign(sheets[0]!.data[0]!, ["Otoño", "Google", null, null, "10000", "4000", sheets[0]!.data[0]![6], "20"]);
    const engine = new SpreadsheetEngine(sheets, functions);
    const row = sheets[1]!.data.findIndex(([channel]) => channel === "Google");
    expect([1, 2, 3, 4].map((x) => engine.value(1, x, row))).toEqual([10000, 4000, 20, 200]);
    expect(engine.value(1, 1, 8)).toBe(10000);
  });
});

describe("Excel", () => {
  it("traduce las fórmulas a como Excel las guarda", () => {
    expect(excelFormula('=SI(A1>0;SUMAR.SI(B:B;"x";C:C);FALSO)')).toBe('IF(A1>0,SUMIF(B:B,"x",C:C),FALSE)');
    expect(excelFormula("=UNIRCADENAS(\",\",VERDADERO,A1:A3)")).toBe('_xlfn.TEXTJOIN(",",TRUE,A1:A3)');
    expect(excelFormula("=SUMA(")).toBe("SUM(");
    expect(excelFormula("=A1 ~ 2")).toBeNull();
  });

  it("escribe un libro que se vuelve a leer igual", async () => {
    const long = "Nombre de hoja demasiado largo para Excel";
    const bytes = writeXlsx({ sheets: [
      emptyWorksheet("Datos", { columns: [{ title: "Canal" }, { title: "Gasto <&>" }], data: [["Google", "$1,200.50"], ["05/03/2026", "=B1*2"], ["=1", true]], styles: { B1: "font-weight: bold; background-color: rgb(1, 2, 3)" }, merges: { A3: [2, 1] } }),
      emptyWorksheet(long.slice(0, 40), { data: [["=Datos!B1", "0044"]] }),
      emptyWorksheet("Final", { data: [[`='${long.slice(0, 40)}'!A1`]] }),
    ] }, functions);
    const sheets = await readXlsxFile(Buffer.from(bytes));
    expect(sheets[0]!.data.slice(0, 2)).toEqual([["Canal", "Gasto <&>"], ["Google", 1200.5]]);
    expect(sheets[0]!.data[2]![0]).toEqual(new Date(Date.UTC(2026, 2, 5)));
    expect(sheets[0]!.data[2]![1]).toBe(2401);
    expect(sheets[1]!.sheet.length).toBeLessThanOrEqual(31);
    expect(sheets[1]!.data[0]).toEqual([1200.5, "0044"]);
    expect(sheets[2]!.data[0]).toEqual([1200.5]);
  });
});

describe("importar", () => {
  it("lee CSV con comillas, saltos y filas vacías", () => {
    expect(parseCsvTable('\uFEFFa;"b;""c"""\r\n\r\n1;"x\ny"')).toEqual([["a", 'b;"c"'], [""], ["1", "x\ny"]]);
  });
  it("recorta lo que no cabe y lo avisa", () => {
    const { content, cut } = workbookFromTables([{ name: "a/b", rows: Array.from({ length: SHEET_LIMITS.rows + 5 }, () => ["x"]) }, { name: "a b", rows: [] }]);
    expect(cut).toBe(true);
    expect(spreadsheetContentSchema.parse(content).sheets.map(({ name }) => name)).toEqual(["a b", "a b 2"]);
    expect(content.sheets[0]!.data).toHaveLength(SHEET_LIMITS.rows);
    expect(workbookFromTables([{ name: "x", rows: [[new Date(Date.UTC(2026, 0, 9)), 5]] }]).content.sheets[0]!.data).toEqual([["09/01/2026", 5]]);
  });
});

describe("rellenar arrastrando", () => {
  it("continúa series y repite lo demás", () => {
    expect(fillSeries(["1", "3"], 2)).toBe("5");
    expect(fillSeries(["1", "3"], -1)).toBe("-1");
    expect(fillSeries(["7"], 1)).toBe("7");
    expect(fillSeries(["1", "2", "4"], 3)).toBe("1");
    expect(fillSeries(["28/02/2026"], 1)).toBe("01/03/2026");
    expect(fillSeries(["2026-01-01", "2026-01-08"], 2)).toBe("2026-01-15");
    expect(fillSeries(["a", "b"], 3)).toBe("b");
    expect(fillSeries([null], 1)).toBeNull();
  });
});
