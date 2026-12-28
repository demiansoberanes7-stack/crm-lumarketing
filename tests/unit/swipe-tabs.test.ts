import { describe, expect, it } from "vitest";
import { neighborTab } from "@/lib/use-swipe-tabs";

describe("deslizar entre pestañas", () => {
  it("pasa a la siguiente o a la anterior y se detiene en las orillas", () => {
    expect(neighborTab(3, 0, 1)).toBe(1);
    expect(neighborTab(3, 2, -1)).toBe(1);
    expect(neighborTab(3, 2, 1)).toBeNull();
    expect(neighborTab(3, 0, -1)).toBeNull();
  });
  it("sin pestaña activa no adivina", () => expect(neighborTab(3, -1, 1)).toBeNull());
});
