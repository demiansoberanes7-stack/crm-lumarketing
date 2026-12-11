import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const cliente = readFileSync(
  path.join(process.cwd(), "src", "components", "expedientes", "expedientes-client.tsx"),
  "utf8"
);

describe("simplicidad de expedientes", () => {
  it("elimina la biblioteca global y los documentos recientes", () => {
    expect(cliente).not.toContain("?all=true");
    expect(cliente).not.toContain("RECENT_KEY");
    expect(cliente).not.toContain("Cómo se llena un expediente");
    expect(cliente).not.toContain("Abiertos recientemente");
    expect(cliente).not.toContain("Documentos y carpetas disponibles");
  });

  it("sube a la carpeta actual sin selector de destino ni renombrado previo", () => {
    expect(cliente).toContain("data-expediente-subir");
    expect(cliente).toContain('form.append("folder", folder);');
    expect(cliente).toContain('activeFolder ?? ""');
    expect(cliente).not.toContain("<select");
    expect(cliente).not.toContain("docName");
  });

  it("crea carpetas en una sola acción inline", () => {
    expect(cliente).toContain("data-expediente-nueva-carpeta");
    expect(cliente).toContain("parentPath: activeFolder || null");
    expect(cliente).toContain('event.key === "Enter"');
    expect(cliente).not.toContain("folderParent");
  });

  it("acepta arrastrar PDF al área de contenido", () => {
    expect(cliente).toContain("onDragOver");
    expect(cliente).toContain("Array.from(event.dataTransfer.files ?? [])");
  });

  it("conserva la navegación por migas y los atributos de prueba", () => {
    expect(cliente).toContain('aria-label="Ruta del expediente"');
    expect(cliente).toContain("data-expediente-abierto");
    expect(cliente).toContain("data-expediente-carpeta");
    expect(cliente).toContain("function subirNivel()");
  });
});
