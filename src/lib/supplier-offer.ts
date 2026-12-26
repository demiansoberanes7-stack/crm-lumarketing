/** Lo que vende un proveedor: un servicio que revendemos o un insumo que consumimos. */
export type SupplierOfferKind = "servicio" | "insumo";
export const SUPPLY_UNITS = [
  { value: "pz", label: "Pieza (pz)", one: "pieza" },
  { value: "kg", label: "Kilo (kg)", one: "kilo" },
  { value: "g", label: "Gramo (g)", one: "gramo" },
  { value: "litro", label: "Litro", one: "litro" },
  { value: "ml", label: "Mililitro (ml)", one: "mililitro" },
  { value: "m", label: "Metro (m)", one: "metro" },
  { value: "caja", label: "Caja", one: "caja" },
] as const;
export const SUPPLY_UNIT_VALUES = SUPPLY_UNITS.map((unit) => unit.value) as [string, ...string[]];
export const unitName = (value: string | null) => SUPPLY_UNITS.find((unit) => unit.value === value)?.one ?? value ?? "unidad";
/** Lo mismo que admite el precio de un insumo. */
export const SUPPLY_MAX_CENTS = 100_000_000;
