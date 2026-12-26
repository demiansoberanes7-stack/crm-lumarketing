import { describe, expect, it } from "vitest";
import { dockScale } from "@/components/app-nav";

describe("aumento de los iconos del menú plegado", () => {
  it("es máximo bajo el cursor y baja con la distancia, igual hacia ambos lados", () => {
    expect(dockScale(0)).toBeCloseTo(1.42);
    expect(dockScale(44)).toBeGreaterThan(1);
    expect(dockScale(44)).toBeLessThan(dockScale(20));
    expect(dockScale(-44)).toBe(dockScale(44));
  });

  it("no toca los iconos lejanos", () => {
    expect(dockScale(96)).toBe(1);
    expect(dockScale(600)).toBe(1);
  });
});
