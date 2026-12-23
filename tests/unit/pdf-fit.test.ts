import { beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { PDFDocument, StandardFonts, type PDFFont } from "pdf-lib";
import { CONTENT_W, MARGIN, PAGE_W, fitText, pdfHeaderRuleY, wrapText } from "@/server/documents/pdf";
import { QUOTE_COLS } from "@/server/quotes/pdf";

let regular: PDFFont;
let bold: PDFFont;

beforeAll(async () => {
  const doc = await PDFDocument.create();
  regular = await doc.embedFont(StandardFonts.Helvetica);
  bold = await doc.embedFont(StandardFonts.HelveticaBold);
});

describe("fitText", () => {
  it("deja el tamaño intacto cuando el texto ya cabe", () => {
    const out = fitText(regular, "$39.50", 10, 80);
    expect(out.size).toBe(10);
    expect(out.text).toBe("$39.50");
  });

  it("encoge la cifra hasta que quepa en su columna", () => {
    const amount = "$99,989,999,900.01";
    const maxWidth = QUOTE_COLS.totalRight - QUOTE_COLS.unitRight - 8;
    const out = fitText(bold, amount, 10, maxWidth);

    expect(out.size).toBeLessThan(10);
    expect(bold.widthOfTextAtSize(out.text, out.size)).toBeLessThanOrEqual(maxWidth);
    expect(out.text).toBe(amount); // solo se achica, no se recorta
  });

  it("recorta con '...' si ni siquiera en el tamaño mínimo cabe", () => {
    const huge = "9".repeat(400);
    const out = fitText(regular, huge, 10, 30, 5);

    expect(regular.widthOfTextAtSize(out.text, out.size)).toBeLessThanOrEqual(30);
    expect(out.text.endsWith("...")).toBe(true);
    expect(out.text.length).toBeGreaterThan(1);
  });

  it("nunca devuelve texto vacío ni tamaño por debajo del mínimo", () => {
    const out = fitText(regular, "X".repeat(500), 12, 10, 6);
    expect(out.text.length).toBeGreaterThan(0);
    expect(out.size).toBeGreaterThanOrEqual(6);
  });
});

describe("separación de encabezados PDF", () => {
  it("coloca el filete bajo la columna que termina más abajo, con el espacio pedido", () => {
    expect(pdfHeaderRuleY(740, 755, 12)).toBe(728);
    expect(pdfHeaderRuleY(755, 740, 12)).toBe(728);
  });

  it("aplica el mismo cálculo al expediente de proyecto y al balance", () => {
    expect(readFileSync(path.resolve(process.cwd(), "src/server/projects/pdf.ts"), "utf8"))
      .toContain("pdfHeaderRuleY(leftContentBottom, headerTop - 31, 10)");
    expect(readFileSync(path.resolve(process.cwd(), "src/server/finances/balance-pdf.ts"), "utf8"))
      .toContain("pdfHeaderRuleY(leftContentBottom, headerTop - date.size - 3, 12)");
  });

  it("mantiene límites de texto y saltos de página en cada generador PDF", () => {
    const sources = [
      ["src/server/projects/pdf.ts", ["pdfHeaderRuleY(", "wrapText(", "fitText(", "checkPage("]],
      ["src/server/finances/balance-pdf.ts", ["pdfHeaderRuleY(", "fitText(", "fitColumnWidths(", "wrapText("]],
      ["src/server/quotes/pdf.ts", ["fitText(", "wrapText(", "checkPage("]],
      ["src/app/api/ofertas/[id]/pdf/route.ts", ["fitLines(", "wrapParagraphs(", "ensure("]],
      ["src/app/api/catalog/[id]/ficha/route.ts", ["fitText(", "wrappedLines(", "ensure("]],
      ["src/server/contratos/export.ts", ["wrapRuns(", "newPage(", "TOP_BOTTOM_MARGIN"]],
      ["src/server/documents/pdf.ts", ["pdfHeaderRuleY(", "fitText(", "wrapText("]],
    ] as const;

    for (const [file, markers] of sources) {
      const source = readFileSync(path.resolve(process.cwd(), file), "utf8");
      for (const marker of markers) expect(source, `${file} debe usar ${marker}`).toContain(marker);
    }
  });
});

describe("wrapText", () => {
  it("parte las condiciones de pago en líneas que caben en la columna", () => {
    const condiciones =
      "50% de anticipo y 50% contra entrega, pagadero por transferencia " +
      "bancaria a más tardar quince días naturales después de la recepción.";
    const colW = CONTENT_W / 2 - 20;
    const lines = wrapText(condiciones, regular, 9, colW);

    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) {
      expect(regular.widthOfTextAtSize(line, 9)).toBeLessThanOrEqual(colW);
    }
    expect(lines.join(" ")).toBe(condiciones);
  });

  it("parte una palabra sola más ancha que la caja", () => {
    // Un código de modelo o una URL sin espacios: antes viajaba entera y se
    // imprimía sobresaliendo de la columna de descripciones.
    const token = "CLAVE-DE-MODELO-MUY-LARGA-SIN-ESPACIOS-PARA-CABER-0123456789";
    const lines = wrapText(token, bold, 11, QUOTE_COLS.descW);

    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) {
      expect(bold.widthOfTextAtSize(line, 11)).toBeLessThanOrEqual(QUOTE_COLS.descW);
    }
    expect(lines.join("")).toBe(token);
  });

  it("parte en el guion antes que a media palabra", () => {
    expect(wrapText("IDEA CONSTRUCTORA-DESARROLLO WEB", regular, 8, 109)).toEqual(["IDEA", "CONSTRUCTORA-", "DESARROLLO WEB"]);
  });

  it("no parte una palabra que ya cabe", () => {
    const colW = CONTENT_W / 2 - 20;
    expect(wrapText("iPhone 15", regular, 9, colW)).toEqual(["iPhone 15"]);
  });
});

describe("geometría de la tabla de cotización", () => {
  it("las columnas caben en la página y dejan hueco entre sí", () => {
    expect(QUOTE_COLS.descX).toBe(MARGIN + 8);
    expect(QUOTE_COLS.descX + QUOTE_COLS.descW).toBeLessThan(QUOTE_COLS.qtyRight - 8);
    expect(QUOTE_COLS.qtyRight).toBeLessThan(QUOTE_COLS.unitRight - 8);
    expect(QUOTE_COLS.unitRight).toBeLessThan(QUOTE_COLS.totalRight - 8);
    // La banda llega al margen, pero el importe se separa 8pt para no quedar
    // pegado al borde del color.
    expect(QUOTE_COLS.totalRight).toBe(PAGE_W - MARGIN - 8);
  });

  it("un importe gigante cabe en cada columna sin cruzar su borde", () => {
    const gigante = "$999,999,999,999.99";
    const columnas = [
      { right: QUOTE_COLS.qtyRight, maxWidth: QUOTE_COLS.qtyRight - (QUOTE_COLS.descX + QUOTE_COLS.descW) - 8, font: regular },
      { right: QUOTE_COLS.unitRight, maxWidth: QUOTE_COLS.unitRight - QUOTE_COLS.qtyRight - 8, font: regular },
      { right: QUOTE_COLS.totalRight, maxWidth: QUOTE_COLS.totalRight - QUOTE_COLS.unitRight - 8, font: bold },
    ];
    for (const col of columnas) {
      const out = fitText(col.font, gigante, 10, col.maxWidth);
      const width = col.font.widthOfTextAtSize(out.text, out.size);
      expect(width).toBeLessThanOrEqual(col.maxWidth);
      expect(col.right - width).toBeGreaterThanOrEqual(MARGIN);
      expect(col.right).toBeLessThanOrEqual(PAGE_W - MARGIN);
    }
  });
});
