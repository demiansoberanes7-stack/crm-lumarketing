import { describe, expect, it } from "vitest";
import { fitColumnWidths } from "@/server/finances/balance-pdf-layout";

describe("layout de tablas del balance PDF", () => {
  it("reduce columnas heredadas que exceden el ancho imprimible", () => {
    const widths = fitColumnWidths([90, 100, 110, 110, 110], 495.28);
    expect(widths.reduce((sum, width) => sum + width, 0)).toBeCloseTo(495.28, 8);
    expect(widths.every((width) => width > 0)).toBe(true);
  });

  it("preserva columnas que ya caben en el área imprimible", () => {
    expect(fitColumnWidths([72, 78, 85, 130, 130], 495.28)).toEqual([72, 78, 85, 130, 130]);
  });
});
