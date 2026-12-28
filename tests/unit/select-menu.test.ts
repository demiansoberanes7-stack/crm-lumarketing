import { describe, expect, it } from "vitest";
import { findOption, placeMenu, stepOption, type MenuOption } from "@/lib/select-menu";

const list = (...labels: string[]): MenuOption[] =>
  labels.map((label, index) => ({ index, label: label.replace("!", ""), disabled: label.startsWith("!"), group: null }));

describe("lista desplegable", () => {
  it("las flechas saltan lo que no se puede elegir y no se salen de la lista", () => {
    const options = list("!Elige", "Alta", "!Media", "Baja");
    expect(stepOption(options, 1, 1)).toBe(3);
    expect(stepOption(options, 3, 1)).toBe(3);
    expect(stepOption(options, 1, -1)).toBe(1);
    expect(stepOption(options, -1, 1)).toBe(1);
    expect(stepOption(options, 1, 8)).toBe(3);
  });

  it("teclear busca sin acentos y una letra repetida recorre las que empiezan igual", () => {
    const options = list("Álamos", "Apartado", "Baja", "!Amueblado");
    expect(findOption(options, "ala", 2)).toBe(0);
    expect(findOption(options, "a", 0)).toBe(1);
    expect(findOption(options, "a", 1)).toBe(0);
    expect(findOption(options, "z", 0)).toBeNull();
    expect(findOption([], "a", 0)).toBeNull();
  });

  const phone = { left: 0, top: 0, right: 390, bottom: 844 };
  it("abre abajo si cabe y arriba si no", () => {
    const down = placeMenu({ left: 20, top: 100, bottom: 144, width: 160 }, { width: 180, height: 300 }, phone);
    expect(down).toMatchObject({ up: false, top: 150, left: 20, width: 180 });
    const up = placeMenu({ left: 20, top: 760, bottom: 804, width: 160 }, { width: 180, height: 300 }, phone);
    expect(up).toMatchObject({ up: true, top: 454 });
  });

  it("no se sale por la derecha ni pasa del ancho de la pantalla", () => {
    const place = placeMenu({ left: 300, top: 100, bottom: 144, width: 44 }, { width: 600, height: 900 }, phone);
    expect(place.left).toBe(8);
    expect(place.width).toBe(374);
    expect(place.maxHeight).toBe(340);
  });
});
