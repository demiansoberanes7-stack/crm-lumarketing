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
    expect(cliente).toContain('onClick={() => irACarpeta(carpeta)}');
    expect(cliente).toContain('doc.folder.startsWith(`${activeFolder}/`)');
  });

  it("aclara dónde se guarda cada documento", () => {
    expect(cliente).toContain("Los archivos se guardan en la carpeta elegida antes de subirlos");
    expect(cliente).toContain("Al soltarlo se sube de inmediato");
    expect(cliente).toContain("Haz clic en una carpeta para entrar");
    expect(cliente).toContain("Haz clic en «Descargar» para abrir el PDF");
  });
});
