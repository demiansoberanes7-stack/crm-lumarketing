import { describe, expect, it } from "vitest";
import { settlesOpen } from "@/lib/use-swipe-menu";

describe("menú que se desliza", () => {
  it("abre con recorrido suficiente o con impulso", () => {
    expect(settlesOpen(120, 300, 0.1, false)).toBe(true);
    expect(settlesOpen(40, 300, 0.1, false)).toBe(false);
    expect(settlesOpen(40, 300, 0.8, false)).toBe(true);
  });
  it("cierra hacia la izquierda y no por un roce", () => {
    expect(settlesOpen(-120, 300, -0.1, true)).toBe(false);
    expect(settlesOpen(-30, 300, -0.1, true)).toBe(true);
    expect(settlesOpen(-30, 300, -0.9, true)).toBe(false);
  });
});
