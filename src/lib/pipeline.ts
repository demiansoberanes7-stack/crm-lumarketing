export const PIPELINES = ["prospectos", "clientes"] as const;

export type PipelineKey = (typeof PIPELINES)[number];

export const PIPELINE_LABELS: Record<PipelineKey, string> = {
  prospectos: "Prospectos",
  clientes: "Clientes",
};

export const PIPELINE_NOUNS: Record<PipelineKey, string> = {
  prospectos: "prospecto",
  clientes: "cliente",
};

export function isPipeline(value: string | null | undefined): value is PipelineKey {
  return !!value && (PIPELINES as readonly string[]).includes(value);
}
