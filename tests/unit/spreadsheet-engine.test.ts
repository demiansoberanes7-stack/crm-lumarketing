import * as functions from "@formulajs/formulajs";
import { describe, expect, it } from "vitest";
import { errorText, formatDate, readCell, SpreadsheetEngine } from "@/lib/spreadsheet/engine";
import { compareSortKeys, displayValue } from "@/lib/spreadsheet/format";
import { FORMULA_HELP } from "@/lib/spreadsheet/functions";
import { cleanStyle, freeSheetName, spreadsheetContentSchema, emptyWorksheet } from "@/lib/spreadsheet/model";
import { columnIndex, columnName, offsetFormula, renameSheetInFormula, reorderFormula, shiftFormula } from "@/lib/spreadsheet/refs";

const calc = (formula: string, data: unknown[][] = [], others: { name: string; data: unknown[][] }[] = []) => {
  const engine = new SpreadsheetEngine([{ name: "Hoja 1", data: [...data, ...Array(30 - data.length).fill([]), [formula]] }, ...others], functions);
  const value = engine.value(0, 0, 30);
  return value instanceof Error ? errorText(value) : value instanceof Date ? formatDate(value) : value;
};

describe("fórmulas de Hojas de cálculo", () => {
  it("respeta la precedencia de Excel", () => {
    expect(calc("=2+3*4^2")).toBe(50);
    expect(calc("=-2^2")).toBe(4);
    expect(calc("=(2+3)*4%")).toBeCloseTo(0.2);
    expect(calc('="a"&1+1')).toBe("a2");
    expect(calc("=10-3-2")).toBe(5);
    expect(calc("=1+1=2")).toBe(true);
  });

  const table = [["Facebook", "$1,200.50", "10"], ["Google", 800, 0], ["Facebook", "300", 5], ["", null, null]];
  it("suma rangos con montos escritos a mano, en español y en inglés", () => {
    expect(calc("=SUMA(B1:B4)", table)).toBe(2300.5);
    expect(calc("=sum(B1:B4)", table)).toBe(2300.5);
    expect(calc("=SUMA(B:B)", table)).toBe(2300.5);
    expect(calc('=SUMAR.SI(A1:A4,"Facebook",B1:B4)', table)).toBe(1500.5);
    expect(calc('=CONTAR.SI(A1:A4;"Facebook")', table)).toBe(2);
    expect(calc("=CONTARA(A1:A4)", table)).toBe(3);
    expect(calc("=PROMEDIO(C1:C4)", table)).toBe(5);
    expect(calc("=ÍNDICE(A1:B3,2,1)", table)).toBe("Google");
    expect(calc('=BUSCARV("Google",A1:B4,2,FALSO)', table)).toBe(800);
    expect(calc('=BUSCARX("Google",A1:A4,B1:B4)', table)).toBe(800);
    expect(calc('=BUSCARV("Bing",A1:B4,2,FALSO)', table)).toBe("#N/D");
    expect(calc("=K.ESIMO.MAYOR(B1:B3,1)", table)).toBe(1200.5);
  });

  it("decide con SI y no evalúa la rama que no toca", () => {
    expect(calc('=SI(C2=0,"sin datos",B2/C2)', table)).toBe("sin datos");
    expect(calc('=SI(B4="","",1)', table)).toBe("");
    expect(calc('=SI.ERROR(B2/C2,"-")', table)).toBe("-");
    expect(calc("=B2/C2", table)).toBe("#¡DIV/0!");
    expect(calc("=Y(B1>1,O(C2=1,C1=10))", table)).toBe(true);
  });

  it("calcula con fechas sin moverlas de día", () => {
    const dates = [["2026-01-31", "15/03/2026"]];
    expect(calc("=B1-A1", dates)).toBe(43);
    expect(calc("=A1+1", dates)).toBe("01/02/2026");
    expect(calc("=FECHA.MES(A1,1)", dates)).toBe("28/02/2026");
    expect(calc("=FECHA(2026,3,15)=B1", dates)).toBe(true);
    expect(calc("=MES(B1)", dates)).toBe(3);
    expect(calc("=HOY()")).toBe(formatDate(new Date()));
    expect(calc('=SIFECHA(A1,B1,"D")', dates)).toBe(43);
    expect(calc("=DIAS(B1,A1)", dates)).toBe(43);
    expect(calc("=DIAS.LAB(A1,B1)", dates)).toBe(30);
    expect(calc("=DIA.LAB(FECHA(2026,3,6),1)", dates)).toBe("09/03/2026");
    expect(readCell("31/02/2026")).toBe("31/02/2026");
  });

  it("lee otras hojas del archivo", () => {
    const other = [{ name: "Gastos de mayo", data: [[10], [20]] }];
    expect(calc("=SUMA('Gastos de mayo'!A1:A2)", [], other)).toBe(30);
    expect(calc("=Inexistente!A1", [], other)).toBe("#¡REF!");
  });

  it("una referencia circular o una cadena larga no cuelgan la hoja", () => {
    expect(calc("=A31")).toBe("#CIRCULAR!");
    const chain = Array.from({ length: 2000 }, (_, y) => [y === 1999 ? 1 : `=A${y + 2}+1`]);
    expect(new SpreadsheetEngine([{ name: "H", data: chain }], functions).value(0, 0, 0)).toBe(2000);
  });

  it("jamás ejecuta código escrito en una celda", () => {
    const box = globalThis as { hacked?: boolean };
    const attacks = ['=globalThis.hacked=true', '=(()=>{globalThis.hacked=true})()', '=SUMA.constructor("globalThis.hacked=true")()', '=constructor("x")', "=utils()", '=1;globalThis.hacked=true', "=`${globalThis.hacked=true}`"];
    for (const attack of attacks) expect(String(calc(attack)), attack).toMatch(/^#/);
    // El evaluador original pegaba el texto de la celda referida dentro del código.
    expect(calc("=A1&B1", [['";globalThis.hacked=true;"', "ok"]])).toBe('";globalThis.hacked=true;"ok');
    expect(box.hacked).toBeUndefined();
    expect(calc('=REPETIR("a",999999999)')).toBe("#¡VALOR!");
  });

  it("todos los ejemplos de la ayuda son fórmulas válidas", () => {
    const data = Array.from({ length: 12 }, (_, y) => [`2026-01-${String(y + 1).padStart(2, "0")}`, y + 1, y + 2, y, 1, 2]);
    for (const { example } of FORMULA_HELP) {
      const value = calc(example, data, [{ name: "Hoja 2", data }]);
      expect(String(value), example).not.toMatch(/ERROR!|NOMBRE|VALOR|REF/);
    }
    expect(Number(calc("=PAGO(12%/12,240,-1500000)"))).toBeCloseTo(16516.29, 1);
  });
});

describe("referencias", () => {
  it("convierte columnas de ida y vuelta", () => {
    for (const index of [0, 25, 26, 77, 701, 702]) expect(columnIndex(columnName(index))).toBe(index);
  });

  it("sigue a las celdas al insertar y borrar, también con $ y desde otra hoja", () => {
    expect(shiftFormula("=SUMA(A1:A5)+$B$3", "H", "H", "row", 2, 1)).toBe("=SUMA(A1:A6)+$B$4");
    expect(shiftFormula("=H!A5", "Otra", "H", "row", 0, 2)).toBe("=H!A7");
    expect(shiftFormula("=A5", "Otra", "H", "row", 0, 2)).toBe("=A5");
    expect(shiftFormula("=A3+SUMA(A1:A5)", "H", "H", "row", 2, -1)).toBe("=#REF!+SUMA(A1:A4)");
    expect(shiftFormula("=SUMA(A3:A8)", "H", "H", "row", 1, -3)).toBe("=SUMA(A2:A5)");
    expect(shiftFormula("=C1&D1", "H", "H", "col", 3, 1)).toBe("=C1&E1");
    expect(shiftFormula('="A5"&A5', "H", "H", "row", 0, 1)).toBe('="A5"&A6');
  });

  it("al rellenar desplaza lo relativo y respeta lo fijo", () => {
    expect(offsetFormula("=A1*$B$1+$A1+A$1", 1, 2)).toBe("=B3*$B$1+$A3+B$1");
    expect(offsetFormula("=A1", 0, -1)).toBe("=#REF!");
    expect(offsetFormula("=LOG10(A1)", 0, 1)).toBe("=LOG10(A2)");
  });

  it("al ordenar, cada fila conserva sus propias celdas y los totales su rango", () => {
    expect(reorderFormula("=B1*C1", "H", "H", "row", (y) => (y === 0 ? 4 : y))).toBe("=B5*C5");
    expect(reorderFormula("=SUMA(B1:B9)", "H", "H", "row", () => 0)).toBe("=SUMA(B1:B9)");
  });

  it("renombra la hoja dentro de las fórmulas", () => {
    expect(renameSheetInFormula("=Gastos!A1+A1", "Gastos", "Gastos de mayo")).toBe("=Gastos de mayo!A1+A1".replace("Gastos de mayo", "'Gastos de mayo'"));
  });
});

describe("formato y guardado", () => {
  const show = (raw: unknown, format: Parameters<typeof displayValue>[2] = "auto") => displayValue(raw, readCell(raw), format, false);
  it("da formato a los números capturados y respeta años, teléfonos y códigos", () => {
    expect(show("1200000")).toBe("1,200,000");
    expect(show("1200000.5")).toBe("1,200,000.5");
    expect(show("2026")).toBe("2026");
    expect(show("6641234567")).toBe("6641234567");
    expect(show("00123")).toBe("00123");
    expect(show("1200000", "moneda")).toBe("$1,200,000.00");
    expect(show("-5", "moneda")).toBe("-$5.00");
    expect(show("15%", "porcentaje")).toBe("15%");
    expect(show("2026-03-15")).toBe("15/03/2026");
    expect(show("1200", "texto")).toBe("1200");
  });

  it("ordena por valor y deja los vacíos al final", () => {
    const sort = (values: string[], descending = false) => [...values].sort((a, b) => compareSortKeys(a, b, descending));
    expect(sort(["$1,000.00", "", "$90.00"])).toEqual(["$90.00", "$1,000.00", ""]);
    expect(sort(["$1,000.00", "", "$90.00"], true)).toEqual(["$1,000.00", "$90.00", ""]);
    expect(sort(["01/02/2026", "15/01/2026"])).toEqual(["15/01/2026", "01/02/2026"]);
  });

  it("solo guarda estilos inofensivos", () => {
    expect(cleanStyle("font-weight: bold; background-color: rgb(1, 2, 3); container-name: moneda")).toBe("font-weight: bold; background-color: rgb(1, 2, 3); container-name: moneda");
    expect(cleanStyle("background-image:url(https://x.test);position:fixed;color:expression(alert(1));background-color:url(x)")).toBe("");
  });

  it("rechaza contenido inválido", () => {
    const parse = (sheets: unknown[]) => spreadsheetContentSchema.safeParse({ sheets }).success;
    const sheet = emptyWorksheet("Hoja 1");
    expect(parse([sheet])).toBe(true);
    expect(parse([sheet, { ...sheet, name: "hoja 1" }])).toBe(false);
    expect(parse([{ ...sheet, styles: { __proto__x: "color:red" } }])).toBe(false);
    expect(parse([{ ...sheet, rows: 99999 }])).toBe(false);
    expect(parse([])).toBe(false);
    expect(freeSheetName(["Hoja 1"])).toBe("Hoja 2");
    expect(freeSheetName(["Enero"], "enero")).toBe("enero 2");
  });
});
