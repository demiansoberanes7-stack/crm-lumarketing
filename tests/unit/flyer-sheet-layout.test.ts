import { describe, expect, it } from "vitest";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { fillFlyerSheet, flyerSheetCell, FLYER_SHEET, toggleFlyerPhotoSelection } from "@/lib/catalog/flyer-sheet-layout";

describe("flyer sheet 4-up layout", () => {
  it("places four full-size flyer cells in two rows and two columns within print margins", () => {
    const cells = [0, 1, 2, 3].map(flyerSheetCell);
    expect(cells[0]!.x).toBeLessThan(cells[1]!.x);
    expect(cells[2]!.x).toBe(cells[0]!.x);
    expect(cells[1]!.y).toBe(cells[0]!.y);
    expect(cells[2]!.y).toBeLessThan(cells[0]!.y);
    for (const cell of cells) {
      expect(cell.x).toBeGreaterThanOrEqual(FLYER_SHEET.margin);
      expect(cell.y).toBeGreaterThanOrEqual(FLYER_SHEET.margin);
      expect(cell.x + cell.width).toBeLessThanOrEqual(FLYER_SHEET.width - FLYER_SHEET.margin);
      expect(cell.y + cell.height).toBeLessThanOrEqual(FLYER_SHEET.height - FLYER_SHEET.margin);
    }
    expect(cells[0]!.width).toBeCloseTo(cells[1]!.width, 8);
    expect(cells[0]!.height).toBeCloseTo(cells[2]!.height, 8);
  });

  it("rejects a fifth flyer cell", () => {
    expect(() => flyerSheetCell(4)).toThrow(RangeError);
  });

  it("repeats one selected property into all four print cells", () => {
    expect(fillFlyerSheet(["property-a"])).toEqual(["property-a", "property-a", "property-a", "property-a"]);
  });

  it("cycles multiple selected properties to use all four print cells", () => {
    expect(fillFlyerSheet(["property-a", "property-b", "property-c"])).toEqual(["property-a", "property-b", "property-c", "property-a"]);
  });

  it("allows selecting and removing up to two photos per flyer", () => {
    expect(toggleFlyerPhotoSelection([], "photo-a")).toEqual(["photo-a"]);
    expect(toggleFlyerPhotoSelection(["photo-a"], "photo-b")).toEqual(["photo-a", "photo-b"]);
    expect(toggleFlyerPhotoSelection(["photo-a", "photo-b"], "photo-c")).toEqual(["photo-a", "photo-b"]);
    expect(toggleFlyerPhotoSelection(["photo-a", "photo-b"], "photo-a")).toEqual(["photo-b"]);
  });

  it("embeds four flyer PDFs as one printable A4 page", async () => {
    const sheet = await PDFDocument.create();
    const sheetPage = sheet.addPage([FLYER_SHEET.width, FLYER_SHEET.height]);
    for (let index = 0; index < 4; index += 1) {
      const flyer = await PDFDocument.create();
      const cell = flyerSheetCell(index);
      const flyerPage = flyer.addPage([cell.width, cell.height]);
      const font = await flyer.embedFont(StandardFonts.HelveticaBold);
      flyerPage.drawText(`Volante ${index + 1}`, { x: 10, y: cell.height - 25, size: 12, font });
      const [embedded] = await sheet.embedPdf(await flyer.save(), [0]);
      sheetPage.drawPage(embedded!, cell);
    }
    const output = await sheet.save();
    const composed = await PDFDocument.load(output);
    expect(composed.getPageCount()).toBe(1);
  });
});
