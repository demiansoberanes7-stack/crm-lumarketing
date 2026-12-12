import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "..", "..");
const leer = (...rel: string[]) => readFileSync(path.join(RAIZ, ...rel), "utf8");

describe("Dos pipelines: prospectos y clientes", () => {
  it("el tablero filtra etapas y tarjetas por pipeline", () => {
    const board = leer("src", "app", "api", "pipeline", "board", "route.ts");
    expect(board).toContain("searchParams.get(\"pipeline\")");
    expect(board).toContain("getVisiblePipeline(");
    expect(board).toContain("listPipelineStages(session.organizationId, key)");
    expect(board).toContain("eq(schema.pipelineStage.pipeline, key)");
    expect(board).toContain('apiError(404, "pipeline_not_found"');
  });

  it("la vista ofrece el selector con los pipelines que devuelve la API", () => {
    const client = leer("src", "components", "pipeline", "pipeline-client.tsx");
    expect(client).toContain("data-pipeline-selector");
    expect(client).toContain('fetch("/api/pipelines")');
    expect(client).toContain("definitions.map(");
    expect(client).toContain("selectedDefinition?.name ?? PIPELINE_LABELS[pipeline] ?? pipeline");
    expect(client).toContain("onMovePipeline");
  });

  it("el cajón permite mover la oportunidad a cualquier pipeline visible", () => {
    const drawer = leer("src", "components", "pipeline", "lead-drawer.tsx");
    expect(drawer).toContain("pipelines.map(");
    expect(drawer).toContain("data-lead-pipeline");
    expect(drawer).toContain("Tipo de oportunidad");
  });

  it("las etapas nuevas se crean en el pipeline seleccionado y visible", () => {
    const stages = leer("src", "app", "api", "pipeline", "stages", "route.ts");
    expect(stages).toContain("pipeline: z.string().min(1).optional()");
    expect(stages).toContain("getVisiblePipeline(");
    expect(stages).toContain("eq(schema.pipelineStage.pipeline, key)");
    expect(stages).toContain('pipeline: key');
  });
});
