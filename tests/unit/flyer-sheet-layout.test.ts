import { describe, expect, it } from "vitest";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { flyerSheetCell, FLYER_SHEET } from "@/lib/catalog/flyer-sheet-layout";

describe("flyer sheet 4-up layout", () => {
  it("places four proportional A4 flyers in two rows and two columns", () => {
    const cells = [0, 1, 2, 3].map(flyerSheetCell);
    expect(cells[0]!.x).toBeLessThan(cells[1]!.x);
    expect(cells[2]!.x).toBe(cells[0]!.x);
    expect(cells[1]!.y).toBe(cells[0]!.y);
    expect(cells[2]!.y).toBeLessThan(cells[0]!.y);
    for (const cell of cells) expect(cell.width / cell.height).toBeCloseTo(FLYER_SHEET.width / FLYER_SHEET.height, 10);
  });

  it("rejects a fifth flyer cell", () => {
    expect(() => flyerSheetCell(4)).toThrow(RangeError);
  });

  it("embeds four flyer PDFs as one printable A4 page", async () => {
    const sheet = await PDFDocument.create();
    const sheetPage = sheet.addPage([FLYER_SHEET.width, FLYER_SHEET.height]);
    for (let index = 0; index < 4; index += 1) {
      const flyer = await PDFDocument.create();
      const flyerPage = flyer.addPage([FLYER_SHEET.width, FLYER_SHEET.height]);
      const font = await flyer.embedFont(StandardFonts.HelveticaBold);
      flyerPage.drawText(`Volante ${index + 1}`, { x: 32, y: 800, size: 18, font });
      const [embedded] = await sheet.embedPdf(await flyer.save(), [0]);
      sheetPage.drawPage(embedded!, flyerSheetCell(index));
    }
    const output = await sheet.save();
    const composed = await PDFDocument.load(output);
    expect(composed.getPageCount()).toBe(1);
  });
});
