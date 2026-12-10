import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const cliente = readFileSync(
  path.join(process.cwd(), "src", "components", "expedientes", "expedientes-client.tsx"),
  "utf8"
);

describe("guía de llenado de expedientes", () => {
  it("explica el flujo completo desde el listado", () => {
    expect(cliente).toContain("data-expedientes-guia");
    expect(cliente).toContain("Cómo se llena un expediente");
    expect(cliente).toContain("1 · Crea el expediente");
    expect(cliente).toContain("4 · Consulta y descarga");
  });

  it("permite entrar a una carpeta, volver y ver sus documentos", () => {
    expect(cliente).toContain("function irACarpeta(");
    expect(cliente).toContain("function subirNivel()");
    expect(cliente).toContain("Subir un nivel");
    expect(cliente).toContain("Ver raíz");
    expect(cliente).toContain('onClick={() => irACarpeta(folder.path)}');
    expect(cliente).toContain('doc.folder.startsWith(`${activeFolder}/`)');
  });

  it("aclara dónde se guarda cada documento", () => {
    expect(cliente).toContain("Los archivos se guardan en la carpeta elegida antes de subirlos");
    expect(cliente).toContain("Al soltarlo se sube de inmediato");
    expect(cliente).toContain("Haz clic en una para entrar y ver lo que hay dentro");
    expect(cliente).toContain("Haz clic en «Descargar» para abrir el PDF");
  });

  it("muestra las carpetas como en Drive: ordenadas y con acceso a subcarpetas", () => {
    expect(cliente).toContain('localeCompare(b, "es-MX", { numeric: true })');
    expect(cliente).toContain("grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4");
    expect(cliente).toContain("Nueva carpeta aquí");
    expect(cliente).toContain("function subcarpetasEnCarpeta(");
    expect(cliente).toContain("Ordenadas por nombre A-Z");
  });

  it("muestra solo documentos y carpetas de expedientes existentes", () => {
    expect(cliente).toContain('fetch("/api/expedientes/documentos?all=true")');
    expect(cliente).toContain('fetch("/api/expedientes/carpetas?all=true")');
    expect(cliente).toContain("data-expedientes-biblioteca");
    expect(cliente).toContain('doc.scope === "expediente"');
    expect(cliente).toContain('folder.scope === "expediente"');
    expect(cliente).toContain("dossierIds.has(doc.ownerId)");
  });
});
