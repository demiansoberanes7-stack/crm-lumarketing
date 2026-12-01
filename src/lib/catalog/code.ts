/** Código corto, legible y derivado del ID único del inventario. */
export function inventoryCodeFromId(id: string): string {
  const suffix = id.replace(/[^a-z0-9]/gi, "").slice(-8).toUpperCase();
  return `LMK-${suffix || "ITEM"}`;
}

export function hasInventoryCode(characteristics: Record<string, string> | null | undefined): boolean {
  return Object.entries(characteristics ?? {}).some(([key, value]) =>
    ["código", "codigo", "code"].includes(key.trim().toLowerCase()) && value.trim().length > 0
  );
}
