import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "..", "..");

function pantallas(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return pantallas(full);
    return entry.name.endsWith(".tsx") ? [full] : [];
  });
}

/** Botones sin manejador que tampoco envían un formulario ni van dentro de un enlace. */
function botonesMudos(file: string): string[] {
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const mudos: string[] = [];
  const visit = (node: ts.Node) => {
    if (
      (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
      /^(button|Button)$/.test(node.tagName.getText())
    ) {
      const attrs = node.attributes.properties;
      const activo = attrs.some(
        (attr) => ts.isJsxSpreadAttribute(attr) || /^(on[A-Z]\w*|formAction|asChild)$/.test(attr.name.getText())
      );
      const tipoButton = attrs.some(
        (attr) => ts.isJsxAttribute(attr) && attr.name.getText() === "type" && attr.initializer?.getText() === '"button"'
      );
      let padre: ts.Node | undefined = node.parent;
      let util = false;
      while (padre && !util) {
        if (ts.isJsxElement(padre)) {
          const tag = padre.openingElement.tagName.getText();
          util = tag === "Link" || tag === "a" || (tag === "form" && !tipoButton);
        }
        padre = padre.parent;
      }
      if (!activo && !util) {
        const { line } = source.getLineAndCharacterOfPosition(node.getStart());
        mudos.push(`${path.relative(RAIZ, file)}:${line + 1}`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return mudos;
}

describe("botones sin función", () => {
  it("ningún botón queda sin acción", () => {
    const mudos = pantallas(path.join(RAIZ, "src"))
      // Vista previa de la ficha: el botón es una muestra del diseño, no un control.
      .filter((file) => !file.endsWith("sheet-design-client.tsx"))
      .flatMap(botonesMudos);
    expect(mudos).toEqual([]);
  });

  it("la app no ofrece cargar datos de demostración", () => {
    expect(existsSync(path.join(RAIZ, "src/app/api/seed/demo/route.ts"))).toBe(false);
    const lista = readFileSync(path.join(RAIZ, "src/components/inbox/conversation-list.tsx"), "utf8");
    expect(lista).not.toMatch(/demostraci|seed\/demo/i);
  });
});
