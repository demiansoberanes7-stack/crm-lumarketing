import { describe, expect, it } from "vitest";
import { isKeyboardOpen, keyboardCovers } from "@/lib/keyboard-viewport";

describe("isKeyboardOpen", () => {
  it("detecta el teclado cuando la ventana conserva su alto", () => {
    expect(isKeyboardOpen({ height: 400, scale: 1 }, { inner: 700, layout: 700 })).toBe(true);
  });

  it("lo detecta aunque innerHeight encoja junto con lo visible", () => {
    expect(isKeyboardOpen({ height: 400, scale: 1 }, { inner: 400, layout: 700 })).toBe(true);
  });

  it("no confunde la barra del navegador con un teclado", () => {
    expect(isKeyboardOpen({ height: 620, scale: 1 }, { inner: 700, layout: 620 })).toBe(false);
  });

  it("ignora el zoom con los dedos", () => {
    expect(isKeyboardOpen({ height: 350, scale: 2 }, { inner: 700, layout: 700 })).toBe(false);
  });
});

describe("keyboardCovers", () => {
  it("deja quieto un buscador de arriba y sube el chat, que está abajo", () => {
    expect(keyboardCovers(160, 400)).toBe(false);
    expect(keyboardCovers(660, 400)).toBe(true);
  });
});
