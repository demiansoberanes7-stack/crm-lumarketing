export const INVENTORY_MODES = ["ambos", "productos", "propiedades"] as const;
export type InventoryMode = (typeof INVENTORY_MODES)[number];
export const DEFAULT_INVENTORY_MODE: InventoryMode = "ambos";

export const INVENTORY_MODE_LABELS: Record<InventoryMode, string> = {
  ambos: "Productos y propiedades",
  productos: "Solo productos",
  propiedades: "Solo propiedades",
};
