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
    expect(client).toContain('form.append("folder", folder);');
    expect(client).toContain('activeFolder ?? ""');
    // Fuera de las carpetas se listan todos: un PDF nunca queda oculto.
    expect(client).toContain("!activeFolder || doc.folder === activeFolder");
    expect(client).not.toMatch(/"[^"]*en la raíz[^"]*"/);
    expect(client).not.toContain("<select");
  });

  it("expone eliminación de carpetas con traslado de documentos al padre", () => {
    const route = readFileSync(path.join(RAIZ, "src", "app", "api", "expedientes", "carpetas", "route.ts"), "utf8");
    const folders = readFileSync(path.join(RAIZ, "src", "server", "expedientes", "folders.ts"), "utf8");
    expect(route).toContain("export const DELETE");
    expect(folders).toContain("set({ folder: parentPath })");
    expect(folders).toContain("eq(schema.expedienteDocumento.folder, folder.path)");
    expect(folders).toContain("scoped(\n        schema.expedienteFolder.organizationId");
  });

  it("expone eliminación de documentos con aislamiento por organización", () => {
    const route = readFileSync(path.join(RAIZ, "src", "app", "api", "expedientes", "documentos", "[id]", "route.ts"), "utf8");
    expect(route).toContain("export const DELETE");
    expect(route).toContain("scoped(schema.expedienteDocumento.organizationId, session.organizationId");
    expect(route).toContain("resolveMediaFile(session.organizationId");
    expect(route).toContain("unlink(absolute)");
  });
});
