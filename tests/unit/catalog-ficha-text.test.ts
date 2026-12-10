import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { safeFichaText } from "@/lib/catalog/ficha-text";

const raiz = process.cwd();
const leer = (...partes: string[]) => readFileSync(path.join(raiz, ...partes), "utf8");

describe("texto de la ficha PDF", () => {
  it("elimina emojis y normaliza puntuación sin perder acentos", () => {
    expect(safeFichaText("Casa 📅 con ‘jardín’ — 2 recs")).toBe("Casa con 'jardín' - 2 recs");
    expect(safeFichaText("🏠 Departamento en venta")).toBe("Departamento en venta");
    expect(safeFichaText("📅")).toBe("");
    expect(safeFichaText("2 baños • 1 auto")).toBe("2 baños - 1 auto");
  });

  it("convierte valores no string antes de dibujarlos", () => {
    expect(safeFichaText({ ciudad: "Tijuana", emoji: "📅" })).toBe('{"ciudad":"Tijuana","emoji":""}');
    expect(safeFichaText(null)).toBe("");
  });

  it("toda la ruta de la ficha dibuja texto saneado", () => {
    const route = leer("src", "app", "api", "catalog", "[id]", "ficha", "route.ts");
    expect(route).toContain('import { safeFichaText } from "@/lib/catalog/ficha-text"');
    expect(route).not.toContain("function safeText(");
    expect(route).toContain("safeFichaText(key)");
    expect(route).toContain("safeFichaText(value)");
    expect(route).not.toContain('typeof value === "string" ? value : JSON.stringify(value)');
    expect(route).toContain("safeFichaText(price)");
  });
});
