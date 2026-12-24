import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PDFDocument, PDFPage, StandardFonts, type PDFFont } from "pdf-lib";
import { PDF_TEXT_LIMITS as L, shortenText, textOverLimit } from "@/lib/pdf-text-limits";
import { CONTENT_W, MARGIN, clean, drawFooterInfo, fitLines, wrapParagraphs, wrapText } from "@/server/documents/pdf";
import { QUOTE_COLS } from "@/server/quotes/pdf";
import { buildContractPdf } from "@/server/contratos/export";
import { buildContratoColaboracion } from "@/server/contratos/plantilla-corretaje";
import { rgb } from "pdf-lib";

const mocks = vi.hoisted(() => ({ getQuote: vi.fn(), getBusinessSettings: vi.fn(), getBranding: vi.fn() }));
vi.mock("@/server/quotes/service", () => ({ getQuote: mocks.getQuote }));
vi.mock("@/server/business-settings", () => ({ getBusinessSettings: mocks.getBusinessSettings }));
vi.mock("@/server/branding", () => ({ getBranding: mocks.getBranding }));
const { quotePdf } = await import("@/server/quotes/pdf");

let regular: PDFFont;
let bold: PDFFont;
beforeAll(async () => {
  const doc = await PDFDocument.create();
  regular = await doc.embedFont(StandardFonts.Helvetica);
  bold = await doc.embedFont(StandardFonts.HelveticaBold);
});

/** El peor texto legible: español en mayúsculas, del largo exacto del límite. */
const caps = (length: number) =>
  "DEPARTAMENTO AMUEBLADO DE TRES RECÁMARAS CON TERRAZA Y VISTA AL MAR EN PLAYAS DE TIJUANA ".repeat(60).slice(0, length - 1) + "M";

describe("cada límite cabe en su caja, aun en mayúsculas", () => {
  const cases: [string, number, () => PDFFont, number, number, number][] = [
    ["partida de cotización", L.itemName, () => bold, 11, QUOTE_COLS.descW, 4],
    ["partida de cotización con foto", L.itemName, () => bold, 11, QUOTE_COLS.descW - 56, 5],
    ["notas de cotización", L.quoteNotes, () => regular, 9, CONTENT_W / 2 - 20, 14],
    ["nombre del proyecto", L.projectName, () => bold, 16, CONTENT_W, 3],
    ["título de tarea", L.taskTitle, () => bold, 10, CONTENT_W - 12, 2],
    ["etapa", L.stepLabel - 4, () => bold, 9, 401, 1],
    ["título en la ficha", L.productName, () => bold, 16, 515, 3],
    ["descripción en una hoja de ficha", L.productDescription, () => regular, 10.5, 515, 38],
    ["frase del volante (letra 6)", L.flyerTagline, () => bold, 6, 229, 1],
    ["encabezado de la ficha", L.fichaHeader, () => bold, 10, 411, 1],
    ["subtítulo de la ficha (letra 8)", L.fichaSubtitle, () => bold, 8, 411, 1],
    ["notas del balance", L.financeNotes, () => regular, 8, 114, 9],
  ];
  it.each(cases)("%s", (_name, limit, font, size, width, maxLines) => {
    expect(wrapText(caps(limit), font(), size, width).length).toBeLessThanOrEqual(maxLines);
  });

  it("los datos del negocio caben completos en el pie", async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage();
    const text = [caps(L.companyEmail), "664 123 4567", "RFC: XAXX010101000", caps(L.companyAddress), caps(L.companyWebsite)].join("   |   ");
    const drawn: string[] = [];
    vi.spyOn(page, "drawText").mockImplementation((line, options) => {
      drawn.push(line);
      expect(options!.y!).toBeGreaterThan(12);
    });
    drawFooterInfo(page, regular, text, { x: MARGIN, y: 30, maxWidth: CONTENT_W - 40, color: rgb(0, 0, 0) });
    expect(drawn.join(" ").replace(/\s+/g, " ")).toBe(text.replace(/\s+/g, " "));
  });
});

describe("textOverLimit", () => {
  it("rechaza lo nuevo que se pasa y dice cuánto", () => {
    expect(textOverLimit([{ label: "El título", value: "x".repeat(12), max: 10 }])).toBe(
      "El título admite máximo 10 caracteres para que quepa en el PDF (lleva 12)."
    );
    expect(textOverLimit([{ label: "El título", value: "x".repeat(10), max: 10 }, { label: "N", value: null, max: 1 }])).toBeNull();
  });
  it("un texto que ya venía largo se guarda igual o más corto, pero no crece", () => {
    const previous = "x".repeat(30);
    const check = (length: number) => textOverLimit([{ label: "T", value: "y".repeat(length), max: 10, previous }]);
    expect(check(30)).toBeNull();
    expect(check(20)).toBeNull();
    expect(check(31)).toContain("máximo 10");
  });
  it("acorta sugerencias en palabra completa", () => {
    expect(shortenText("Casa con jardín amplio y alberca", 20)).toBe("Casa con jardín…");
    expect(shortenText("corto", 20)).toBe("corto");
  });
});

describe("texto difícil", () => {
  it("un emoji, comillas o un salto de línea no tiran el PDF", () => {
    expect(clean("“Casa” – vista… 🏠")).toBe('"Casa" - vista... ?');
    expect(wrapParagraphs("Uno 🏠\n\nDos\r\nTres", regular, 9, 200)).toEqual(["Uno ?", "Dos", "Tres"]);
  });
  it("fitLines solo recorta cuando ni la letra mínima alcanza", () => {
    expect(fitLines(bold, "Casa", 11, 200, 2)).toMatchObject({ lines: ["Casa"], cut: false, size: 11 });
    expect(fitLines(bold, caps(4000), 11, 200, 2)).toMatchObject({ cut: true, size: 5 });
  });
});

describe("documentos guardados por encima del límite", () => {
  type Run = { page: PDFPage; text: string; x: number; y: number; right: number };
  let runs: Run[];
  beforeEach(() => {
    runs = [];
    const original = PDFPage.prototype.drawText;
    vi.spyOn(PDFPage.prototype, "drawText").mockImplementation(function (this: PDFPage, text, options) {
      runs.push({ page: this, text, x: options!.x!, y: options!.y!, right: options!.x! + options!.font!.widthOfTextAtSize(text, options!.size!) });
      return original.call(this, text, options);
    });
    mocks.getBusinessSettings.mockResolvedValue({ companyName: caps(200), email: "a@b.mx", phone: "664", rfc: "X", address: caps(160), website: "", logoUrl: "" });
    mocks.getBranding.mockResolvedValue({ pdfColors: { header: "#1e3a8a", accent: "#2563eb" } });
  });
  afterEach(() => vi.restoreAllMocks());

  const words = (prefix: string, count: number) => Array.from({ length: count }, (_, i) => `${prefix}${i}`);
  const expectInside = (margin: number) => {
    for (const run of runs) {
      expect(run.x, run.text).toBeGreaterThanOrEqual(margin - 0.01);
      expect(run.right, run.text).toBeLessThanOrEqual(run.page.getWidth() - margin + 0.01);
      expect(run.y, run.text).toBeGreaterThan(12);
      expect(run.y, run.text).toBeLessThan(run.page.getHeight() - 30);
    }
  };

  it("la cotización imprime todo, en varias hojas y sin tocar el pie", async () => {
    const name = words("nombre", 80);
    const long = words("detalle", 2500);
    const notes = words("nota", 700);
    mocks.getQuote.mockResolvedValue({
      quoteNumber: "COT-0001", createdAt: new Date(), validUntil: null, contactName: "Ana", contactEmail: null, contactPhone: null,
      message: notes.join(" "), paymentMethod: null, subtotal: 1, discountType: null, discountValue: null, discountAmount: 0, taxRate: 16, taxAmount: 1, total: 2,
      items: [
        { name: "Corta", description: null, longDescription: null, quantity: 1, unitPrice: 100, imageStoragePath: null, imageMimeType: null, imageBytes: null },
        { name: name.join(" "), description: "Descripción", longDescription: long.join(" "), quantity: 1, unitPrice: 9_999_999_999_99, imageStoragePath: null, imageMimeType: null, imageBytes: null },
      ],
    });
    const pdf = await PDFDocument.load((await quotePdf("org", "qt"))!.bytes);
    expect(pdf.getPageCount()).toBeGreaterThan(3);
    expectInside(MARGIN);
    const printed = new Set(runs.flatMap((run) => run.text.split(" ")));
    for (const word of [...name, ...long, ...notes]) expect(printed.has(word), word).toBe(true);
    // Los renglones del cuerpo no bajan a la zona del pie.
    for (const run of runs) if (/detalle|nota\d/.test(run.text)) expect(run.y).toBeGreaterThan(60);
  });

  it("el contrato imprime completos los nombres de las firmas", async () => {
    const names = ["VICTOR", "EFRAIN", "AXEL"].map((key) => words(key.toLowerCase(), 25));
    const contract = buildContratoColaboracion({
      PARTICIPANTE_VICTOR: names[0]!.join(" "), PARTICIPANTE_EFRAIN: names[1]!.join(" "), PARTICIPANTE_AXEL: names[2]!.join(" "),
    });
    contract.paragraphs = [];
    await buildContractPdf(contract, "a4", "test");
    expectInside(3 / 2.54 * 72);
    const printed = new Set(runs.flatMap((run) => run.text.split(" ")));
    for (const word of names.flat()) expect(printed.has(word), word).toBe(true);
  });
});
