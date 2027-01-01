import { describe, expect, it } from "vitest";
import { bubbleTilt, cardTilt, PULL_AT, pullDistance, slidesEnough, streakOf, thumbCenter } from "@/components/effects/math";
import { featureOn } from "@/server/features";

describe("Microinteracciones", () => {
  it("nacen apagadas y se encienden con su nombre o con «todas»", () => {
    const before = process.env.FUNCIONES_NUEVAS;
    try {
      delete process.env.FUNCIONES_NUEVAS;
      expect(featureOn("efectos")).toBe(false);
      process.env.FUNCIONES_NUEVAS = "ads, efectos";
      expect(featureOn("efectos")).toBe(true);
      process.env.FUNCIONES_NUEVAS = "todas";
      expect(featureOn("efectos")).toBe(true);
    } finally {
      if (before === undefined) delete process.env.FUNCIONES_NUEVAS; else process.env.FUNCIONES_NUEVAS = before;
    }
  });

  it("la racha cuenta días seguidos; hoy puede faltar, pero un hueco la corta", () => {
    expect(streakOf(["2026-12-31", "2026-12-30", "2026-12-29"], "2026-12-31")).toBe(3);
    expect(streakOf(["2026-12-30", "2026-12-29"], "2026-12-31")).toBe(2);
    expect(streakOf(["2026-12-31", "2026-12-29"], "2026-12-31")).toBe(1);
    expect(streakOf(["2026-12-28"], "2026-12-31")).toBe(0);
    expect(streakOf(["2027-01-01", "2027-01-01", "2026-12-31"], "2027-01-01")).toBe(2);
    expect(streakOf([], "2026-12-31")).toBe(0);
  });

  it("jalar poco no actualiza y el tirón tiene tope", () => {
    expect(pullDistance(-20)).toBe(0);
    expect(pullDistance(60)).toBeLessThan(PULL_AT);
    expect(pullDistance(150)).toBeGreaterThanOrEqual(PULL_AT);
    expect(pullDistance(5_000)).toBe(110);
  });

  it("solo confirma quien llega al final", () => {
    expect(slidesEnough(100, 200)).toBe(false);
    expect(slidesEnough(190, 200)).toBe(true);
    expect(slidesEnough(0, 0)).toBe(false);
  });

  it("la burbuja sigue al botón de la barra y las inclinaciones tienen límite", () => {
    expect(thumbCenter(0, 0, 30, 318)).toBe(9);
    expect(thumbCenter(30, 0, 30, 318)).toBe(309);
    expect(thumbCenter(5, 5, 5, 318)).toBe(9);
    expect(bubbleTilt(100)).toBe(-28);
    expect(cardTilt(0.5, 0.5)).toEqual({ rx: 0, ry: 0 });
    expect(cardTilt(9, -9)).toEqual({ rx: 4, ry: 4 });
  });
});
