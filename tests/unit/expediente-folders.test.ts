import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { normalizeFolderPath } from "@/server/expedientes/folders";

const RAIZ = path.resolve(import.meta.dirname, "..", "..");

describe("carpetas de expedientes", () => {
  it("normaliza rutas padre/subcarpeta y rechaza traversal", () => {
    expect(normalizeFolderPath("Contratos/2026" )).toBe("Contratos/2026");
    expect(normalizeFolderPath("  Cliente  / Identificaciones ")).toBe("Cliente/Identificaciones");
    expect(normalizeFolderPath("../privado")).toBeNull();
    expect(normalizeFolderPath("Contratos//2026")).toBe("Contratos/2026");
  });

  it("permite guardar documentos en la raíz del expediente sin crear una carpeta General", () => {
    const route = readFileSync(path.join(RAIZ, "src", "app", "api", "expedientes", "documentos", "route.ts"), "utf8");
    const client = readFileSync(path.join(RAIZ, "src", "components", "expedientes", "expedientes-client.tsx"), "utf8");
    expect(route).toContain('let safeFolder = ""');
    expect(client).toContain('<option value="">Expediente (raíz)</option>');
    expect(client).toContain('doc.folder === "General"');
    expect(client).not.toContain('<option value="General">General</option>');
  });
});
