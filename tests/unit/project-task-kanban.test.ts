import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getTableColumns } from "drizzle-orm";
import { schema } from "@/lib/db";
import { createTaskSchema, updateTaskSchema } from "@/lib/project-contract";

const RAIZ = path.resolve(process.cwd());
function leer(...partes: string[]) {
  return readFileSync(path.join(RAIZ, ...partes), "utf8");
}

describe("Kanban de tareas por etapas del proyecto", () => {
  it("anida las tareas a una etapa en la base de datos", () => {
    const columnas = getTableColumns(schema.projectTask);
    expect(columnas).toHaveProperty("stepKey");
    expect(leer("src", "lib", "db", "schema.ts")).toContain('project_task_project_step_idx');
  });

  it("la migración está registrada y recupera la columna en lectura y escritura", () => {
    const sql = leer("drizzle", "0111_project_task_step.sql");
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS "step_key" varchar(100)');
    expect(leer("drizzle", "meta", "_journal.json")).toContain('"tag": "0111_project_task_step"');
    expect(leer("src", "server", "read-schema.ts")).toContain("project_task ADD COLUMN IF NOT EXISTS step_key varchar(100)");
    expect(leer("src", "server", "tasks", "write-schema.ts")).toContain("project_task ADD COLUMN IF NOT EXISTS step_key varchar(100)");
  });

  it("acepta la etapa al crear y al actualizar una tarea", () => {
    expect(createTaskSchema.safeParse({ title: "Llamar", stepKey: "objetivos" }).success).toBe(true);
    expect(updateTaskSchema.safeParse({ stepKey: null }).success).toBe(true);
    expect(createTaskSchema.safeParse({ title: "Llamar", stepKey: 42 }).success).toBe(false);
  });

  it("el servicio valida la etapa y expone el movimiento", () => {
    const service = leer("src", "server", "projects", "service.ts");
    expect(service).toContain("export async function validateTaskStep(");
    expect(service).toContain("export async function moveTaskToStep(");
    expect(service).toContain("La etapa no pertenece a este proyecto");
    const route = leer("src", "app", "api", "projects", "[id]", "tasks", "[taskId]", "step", "route.ts");
    expect(route).toContain("moveTaskToStep(");
  });

  it("el tablero mueve tareas con arrastrar y soltar", () => {
    const board = leer("src", "components", "projects", "project-task-board.tsx");
    expect(board).toContain("DndContext");
    expect(board).toContain("useDraggable");
    expect(board).toContain("useDroppable");
    expect(board).toContain("/step`");
    const detail = leer("src", "components", "projects", "project-detail.tsx");
    expect(detail).toContain("Por etapa");
    expect(detail).toContain("Por estado");
    expect(detail).toContain("ProjectTaskBoard");
  });

  it("en móvil usa pestañas horizontales, chips y carrusel con scroll-snap", () => {
    const board = leer("src", "components", "projects", "project-task-board.tsx");
    expect(board).toContain('className="lg:hidden -mx-4 space-y-3"');
    expect(board).toContain('className="hidden lg:block"');
    expect(board).toContain("no-scrollbar flex overflow-x-auto border-b");
    expect(board).toContain("rounded-full border px-3 py-1.5 text-xs");
    expect(board).toContain("snap-x snap-mandatory gap-3 overflow-x-auto");
    expect(board).toContain("w-[78vw] max-w-sm shrink-0 snap-start");
    // Flotando tapaba la tarea que se estaba leyendo.
    expect(board).not.toContain("sticky bottom-3");
    expect(board).toContain('href="#nueva-tarea"');
    const detail = leer("src", "components", "projects", "project-detail.tsx");
    expect(detail).toContain('id="nueva-tarea"');
  });

  it("ofrece concluir tareas y diferencia sus estados en escritorio y móvil", () => {
    const board = leer("src", "components", "projects", "project-task-board.tsx");
    expect(board).toContain('body: JSON.stringify({ estado: "terminado" })');
    expect(board).toContain("Concluir");
    expect(board).toContain("border-l-warning");
    expect(board).toContain("border-l-success");
    expect(board).toContain("hidden lg:block");
  });
});
