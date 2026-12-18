export const FLYER_SHEET = { width: 595.28, height: 841.89, margin: 14, gutter: 12 } as const;

export type FlyerSheetCell = { x: number; y: number; width: number; height: number };

export function flyerSheetCell(index: number): FlyerSheetCell {
  if (!Number.isInteger(index) || index < 0 || index > 3) throw new RangeError("Flyer sheet supports indices 0–3");
  const cellWidth = (FLYER_SHEET.width - FLYER_SHEET.margin * 2 - FLYER_SHEET.gutter) / 2;
  const cellHeight = (FLYER_SHEET.height - FLYER_SHEET.margin * 2 - FLYER_SHEET.gutter) / 2;
  const scale = Math.min(cellWidth / FLYER_SHEET.width, cellHeight / FLYER_SHEET.height);
  const drawWidth = FLYER_SHEET.width * scale;
  const drawHeight = FLYER_SHEET.height * scale;
  const column = index % 2;
  const row = Math.floor(index / 2);
  const cellX = FLYER_SHEET.margin + column * (cellWidth + FLYER_SHEET.gutter);
  const cellTop = FLYER_SHEET.height - FLYER_SHEET.margin - row * (cellHeight + FLYER_SHEET.gutter);
  return {
    x: cellX + (cellWidth - drawWidth) / 2,
    y: cellTop - cellHeight + (cellHeight - drawHeight) / 2,
    width: drawWidth,
    height: drawHeight,
  };
}
