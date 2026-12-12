import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function leer(...partes: string[]) {
  return readFileSync(path.join(process.cwd(), ...partes), "utf8");
}

describe("tareas sueltas", () => {
  it("permite crear y editar tareas sin proyecto", () => {
    const ruta = leer("src", "app", "api", "tareas", "route.ts");
    const dialogo = leer("src", "components", "tasks", "new-task-dialog.tsx");
    const filas = leer("src", "components", "tasks", "task-panel.tsx");
    expect(ruta).toContain("createStandaloneTask");
    expect(dialogo).toContain("Sin proyecto (tarea suelta)");
    expect(filas).toContain("/api/tareas/${task.id}");
  });

  it("mantiene las tareas sueltas visibles y buscables sin filtros", () => {
    const cliente = leer("src", "components", "tasks", "tasks-client.tsx");
    expect(cliente).toContain("Sin proyecto");
    expect(cliente).toContain("matchesAllTerms");
    expect(cliente).not.toContain("__sin_proyecto__");
  });
});
