import type { PipelineKey } from "@/lib/pipeline";
import type { StageKind } from "@/lib/types";

export type PipelineStageTemplate = {
  readonly name: string;
  readonly kind: StageKind;
};

const PROSPECT_STAGES: readonly PipelineStageTemplate[] = [
  { name: "Nuevo contacto", kind: "open" },
  { name: "Calificado", kind: "qualified" },
  { name: "Visita agendada", kind: "open" },
  { name: "Negociación", kind: "open" },
  { name: "Cierre ganado", kind: "won" },
  { name: "Cierre perdido", kind: "lost" },
];

const CLIENT_STAGES: readonly PipelineStageTemplate[] = [
  { name: "Nuevo cliente", kind: "open" },
  { name: "En seguimiento", kind: "open" },
  { name: "Buscando propiedad", kind: "qualified" },
  { name: "Visita agendada", kind: "open" },
  { name: "Negociación", kind: "open" },
  { name: "Cliente cerrado", kind: "won" },
  { name: "Cierre perdido", kind: "lost" },
];

export function stageTemplatesFor(pipeline: PipelineKey): readonly PipelineStageTemplate[] {
  return pipeline === "clientes" ? CLIENT_STAGES : PROSPECT_STAGES;
}

export function firstOpeningTemplate(
  pipeline: PipelineKey
): PipelineStageTemplate | null {
  return (
    stageTemplatesFor(pipeline).find(
      (stage) => stage.kind === "open" || stage.kind === "qualified"
    ) ?? null
  );
}
