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
    expect(client).toContain("selectedDefinition?.isSystem");
    expect(client).toContain("contactTypeLabels.cliente");
    expect(client).toContain("contactTypeLabels.prospecto");
    expect(client).toContain("onMovePipeline");
  });

  it("mantiene columnas acotadas y desplazables para recorrer oportunidades", () => {
    const client = leer("src", "components", "pipeline", "pipeline-client.tsx");
    expect(client).toContain("flex min-h-0 flex-1 gap-3 overflow-x-auto");
    expect(client).toContain("min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain");
  });

  it("mantiene un área desplazable por etapa y en teléfono muestra una lista por etapa sin filtros", () => {
    const client = leer("src", "components", "pipeline", "pipeline-client.tsx");
    expect(client).toContain('"flex min-h-0 flex-1 flex-col p-3 sm:p-4"');
    expect(client).toContain("<PipelineMobile");
    const mobile = leer("src", "components", "pipeline", "pipeline-mobile.tsx");
    expect(mobile).toContain('aria-label="Etapas del pipeline"');
    expect(mobile).toContain("onMoveStage(event.target.value)");
    expect(mobile).not.toContain("Todos los asesores");
    expect(mobile).not.toContain('type="date"');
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
