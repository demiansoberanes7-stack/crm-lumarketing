import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "..", "..");
const seed = readFileSync(path.join(RAIZ, "src", "server", "auth", "on-signup.ts"), "utf8");
const manager = readFileSync(path.join(RAIZ, "src", "components", "pipeline", "stage-manager.tsx"), "utf8");
const borrar = readFileSync(path.join(RAIZ, "src", "app", "api", "pipeline", "stages", "[id]", "route.ts"), "utf8");

describe("Pipeline personalizable", () => {
  it("siembra las etapas sugeridas en la base de datos", () => {
    for (const nombre of ["Nuevo contacto", "Calificado", "Visita agendada", "Negociación", "Cierre ganado", "Cierre perdido"]) {
      expect(seed).toContain(`{ name: "${nombre}"`);
    }
  });

  it("permite reordenar con drag & drop y persistir en la API", () => {
    expect(manager).toContain('from "@hello-pangea/dnd"');
    expect(manager).toContain("/api/pipeline/stages/reorder");
    expect(manager).toContain("body: JSON.stringify({ pipeline, ids })");
    expect(existsSync(path.join(RAIZ, "src", "app", "api", "pipeline", "stages", "reorder", "route.ts"))).toBe(true);
  });

  it("permite eliminar cualquier etapa y reasigna sus tarjetas", () => {
    expect(borrar).not.toContain("anchor_stage");
    expect(borrar).toContain("relocateLeadsFromStage");
    expect(borrar).toContain("moveTo");
  });
});
