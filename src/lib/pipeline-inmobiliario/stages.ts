export const PIPELINE_INMOBILIARIO_KEY = "inmobiliario" as const;

export const INMOBILIARIO_STAGES = [
  { key: "nuevo", name: "Nuevo", kind: "open", position: 0 },
  { key: "contactado", name: "Contactado", kind: "open", position: 1 },
  { key: "visita_agendada", name: "Visita agendada", kind: "open", position: 2 },
  { key: "visita_realizada", name: "Visita realizada", kind: "open", position: 3 },
  { key: "oferta", name: "Oferta", kind: "qualified", position: 4 },
  { key: "cerrado_ganado", name: "Cerrado ganado", kind: "won", position: 5 },
  { key: "perdido", name: "Perdido", kind: "lost", position: 6 },
] as const;

export type InmobiliarioStageKey = (typeof INMOBILIARIO_STAGES)[number]["key"];

const ORDER = INMOBILIARIO_STAGES.map((s) => s.key);

export function stageIndex(key: string): number {
  return ORDER.indexOf(key as InmobiliarioStageKey);
}

export function isTerminal(key: string): boolean {
  return key === "cerrado_ganado" || key === "perdido";
}

/** Las siete etapas base son parte del contrato, no etapas desechables. */
export function isCanonicalInmobiliarioStage(
  pipelineKey: string,
  stageKey: string
): boolean {
  return (
    pipelineKey === PIPELINE_INMOBILIARIO_KEY &&
    ORDER.includes(stageKey as InmobiliarioStageKey)
  );
}

export function canAdvance(fromKey: string, toKey: string): boolean {
  if (fromKey === "perdido") return false;
  const from = stageIndex(fromKey);
  const to = stageIndex(toKey);
  if (from < 0 || to < 0) return false;
  if (toKey === "perdido") return fromKey !== "perdido";
  if (toKey === "cerrado_ganado") return fromKey === "oferta";
  return to === from + 1;
}
