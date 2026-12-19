export const FLYER_SHEET = { width: 595.28, height: 841.89, margin: 20, gutter: 8 } as const;

export type FlyerSheetCell = { x: number; y: number; width: number; height: number };

export function fillFlyerSheet<T>(items: readonly T[]): [T, T, T, T] {
  if (items.length < 1 || items.length > 4) throw new RangeError("Flyer sheet requires 1–4 selected items");
  return [items[0]!, items[1 % items.length]!, items[2 % items.length]!, items[3 % items.length]!];
}

export function toggleFlyerPhotoSelection(selectedIds: readonly string[], photoId: string): string[] {
  if (selectedIds.includes(photoId)) return selectedIds.filter((id) => id !== photoId);
  if (selectedIds.length >= 2) return [...selectedIds];
  return [...selectedIds, photoId];
}

export function flyerSheetCell(index: number): FlyerSheetCell {
  if (!Number.isInteger(index) || index < 0 || index > 3) throw new RangeError("Flyer sheet supports indices 0–3");
  const cellWidth = (FLYER_SHEET.width - FLYER_SHEET.margin * 2 - FLYER_SHEET.gutter) / 2;
  const cellHeight = (FLYER_SHEET.height - FLYER_SHEET.margin * 2 - FLYER_SHEET.gutter) / 2;
  const column = index % 2;
  const row = Math.floor(index / 2);
  const cellX = FLYER_SHEET.margin + column * (cellWidth + FLYER_SHEET.gutter);
  const cellTop = FLYER_SHEET.height - FLYER_SHEET.margin - row * (cellHeight + FLYER_SHEET.gutter);
  return {
    x: cellX,
    y: cellTop - cellHeight,
    width: cellWidth,
    height: cellHeight,
  };
}
