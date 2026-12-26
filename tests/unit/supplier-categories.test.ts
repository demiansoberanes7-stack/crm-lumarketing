import { describe, expect, it } from "vitest";
import { categoryLabel, categoryTone, DEFAULT_SUPPLIER_CATEGORIES, SUPPLIER_CATEGORY_MAX, supplierCategoriesSchema } from "@/lib/supplier-categories";

describe("categorías de proveedores", () => {
  it("la lista inicial es válida", () => {
    expect(supplierCategoriesSchema.safeParse(DEFAULT_SUPPLIER_CATEGORIES).success).toBe(true);
  });

  it("rechaza nombres vacíos, repetidos y más del máximo", () => {
    const many = (count: number) => Array.from({ length: count }, (_, i) => ({ value: `cat-${i}`, label: `Categoría ${i}` }));
    expect(supplierCategoriesSchema.safeParse([{ value: "a", label: "  " }]).success).toBe(false);
    expect(supplierCategoriesSchema.safeParse([{ value: "a", label: "Imprenta" }, { value: "b", label: "imprenta " }]).success).toBe(false);
    expect(supplierCategoriesSchema.safeParse(many(SUPPLIER_CATEGORY_MAX)).success).toBe(true);
    expect(supplierCategoriesSchema.safeParse(many(SUPPLIER_CATEGORY_MAX + 1)).success).toBe(false);
  });

  it("una quitada conserva su nombre y deja libre ese nombre", () => {
    const list = [{ value: "a", label: "Imprenta", hidden: true }, { value: "b", label: "Imprenta" }];
    expect(supplierCategoriesSchema.safeParse(list).success).toBe(true);
    expect(categoryLabel(list, "a")).toBe("Imprenta");
    expect(categoryLabel(list, "antigua")).toBe("antigua");
    expect(categoryLabel(list, null)).toBeNull();
  });

  it("cada categoría tiene siempre el mismo color", () => {
    expect(categoryTone("cat-1")).toBe(categoryTone("cat-1"));
    expect(categoryTone(null)).toContain("bg-subtle");
  });
});
