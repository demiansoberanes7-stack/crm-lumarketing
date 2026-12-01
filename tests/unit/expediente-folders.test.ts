import { describe, expect, it } from "vitest";
import { normalizeFolderPath } from "@/server/expedientes/folders";

describe("carpetas de expedientes", () => {
  it("normaliza rutas padre/subcarpeta y rechaza traversal", () => {
    expect(normalizeFolderPath("Contratos/2026" )).toBe("Contratos/2026");
    expect(normalizeFolderPath("  Cliente  / Identificaciones ")).toBe("Cliente/Identificaciones");
    expect(normalizeFolderPath("../privado")).toBeNull();
    expect(normalizeFolderPath("Contratos//2026")).toBe("Contratos/2026");
  });
});
