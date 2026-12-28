import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const read = (...parts: string[]) => readFileSync(path.join(ROOT, ...parts), "utf8");

describe("indicadores de proyectos y tareas", () => {
  it("expone agregados multi-tenant de tareas de proyectos activos", () => {
    const service = read("src", "server", "projects", "tasks.ts");
    expect(service).toContain("export async function getProjectTaskCounts(");
    expect(service).toContain("isNull(schema.projectTask.archivedAt)");
    expect(service).toContain("isNull(schema.project.archivedAt)");
    expect(read("src", "app", "api", "projects", "task-counts", "route.ts")).toContain("getProjectTaskCounts");
  });

  it("mantiene los indicadores del trabajo en la navegación", () => {
    const nav = read("src", "config", "nav.ts");
    const appNav = read("src", "components", "app-nav.tsx");
    expect(nav).toContain('taskBadge: "pending"');
    expect(nav).toContain('taskBadge: "projects"');
    expect(appNav).toContain("projectTaskCounts");
    expect(appNav).toContain("ProjectTaskSublist");
    expect(read("src", "components", "use-project-task-counts.ts")).toContain("projectName");
    expect(read("src", "server", "projects", "tasks.ts")).toContain("projectName: schema.project.name");
  });

  it("permite abrir un proyecto y una tarea desde un enlace", () => {
    const projects = read("src", "components", "projects", "projects-client.tsx");
    const detail = read("src", "components", "projects", "project-detail.tsx");
    const row = read("src", "components", "tasks", "task-panel.tsx");
    expect(projects).toContain('params.get("taskId")');
    expect(projects).toContain("/projects?${query.toString()}");
    expect(detail).toContain("focusTaskId={taskId}");
    expect(row).toContain("initialExpanded");
  });

  it("pone el formulario de nueva tarea antes del Kanban", () => {
    const detail = read("src", "components", "projects", "project-detail.tsx");
    expect(detail.indexOf('id="nueva-tarea"')).toBeGreaterThan(0);
    expect(detail.indexOf('id="nueva-tarea"')).toBeLessThan(detail.indexOf("<ProjectTaskBoard"));
  });
});
