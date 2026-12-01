import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "..", "..");
const leer = (...rel: string[]) => readFileSync(path.join(RAIZ, ...rel), "utf8");

describe("Dos pipelines: prospectos y clientes", () => {
  it("el tablero filtra etapas y tarjetas por pipeline", () => {
    const board = leer("src", "app", "api", "pipeline", "board", "route.ts");
    expect(board).toContain("searchParams.get(\"pipeline\")");
    expect(board).toContain("listPipelineStages(session.organizationId, pipeline)");
    expect(board).toContain("eq(schema.pipelineStage.pipeline, pipeline)");
  });

  it("la vista ofrece el selector de pipeline", () => {
    const client = leer("src", "components", "pipeline", "pipeline-client.tsx");
    expect(client).toContain("data-pipeline-selector");
    expect(client).toContain("PIPELINE_LABELS");
    expect(client).toContain("onMovePipeline");
  });

  it("el cajón permite elegir si la oportunidad es prospecto o cliente", () => {
    const drawer = leer("src", "components", "pipeline", "lead-drawer.tsx");
    expect(drawer).toContain("data-lead-pipeline");
    expect(drawer).toContain("Tipo de oportunidad");
  });

  it("las etapas nuevas se crean en el pipeline seleccionado", () => {
    const stages = leer("src", "app", "api", "pipeline", "stages", "route.ts");
    expect(stages).toContain("pipeline: z.enum([\"prospectos\", \"clientes\"])");
    expect(stages).toContain("eq(schema.pipelineStage.pipeline, pipeline)");
  });
});
