/**
 * Patrón de RESPALDO de intención de escalado (FR-022). Se evalúa sobre el
 * mensaje del cliente ANTES del LLM: si matchea, el handoff ocurre aunque el
 * modelo no lo detecte. Diseñado para exigir un verbo de contacto cerca del
 * objeto humano — "somos 4 personas" NO matchea (test unitario).
 */
export const HANDOFF_BACKUP_REGEX =
  /(?:quiero|necesito|quisiera|requiero|podria|puedo|me gustaria|pasame|pasas|pasar|comunicarme|comunicame|contactar|hablar)(?:\s+[^.!?,;:]+){0,4}?\s+(?:asesor|humano|persona|alguien)|atencion(?:\s+de)?\s+(?:un|una)?\s*(?:humana|persona)/i;

function normalizeComparableText(value: string): string {
  return value
    .normalize("NFKC")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("es-MX")
    .replace(/\s+/g, " ")
    .trim();
}

function hasNegationOrPastContext(text: string, matchIndex: number): boolean {
  const before = text.slice(Math.max(0, matchIndex - 48), matchIndex);
  if (/(?:^|[.!?;,])\s*(?:no|nunca|jamas|sin)\b[^.!?;,]*$/u.test(before)) return true;
  return /\b(?:ayer|anoche|la semana pasada|hablamos|hable|hablo|contacte|contactamos|atendio|atendimos)\b/u.test(before);
}

export function matchesHandoffIntent(text: string): boolean {
  const comparable = normalizeComparableText(text);
  const pattern = new RegExp(HANDOFF_BACKUP_REGEX.source, "giu");
  for (const match of comparable.matchAll(pattern)) {
    if (!hasNegationOrPastContext(comparable, match.index ?? 0)) return true;
  }
  return false;
}

export type PipelineKeywordRule = { keyword: string; stage: string };

/**
 * Reglas de palabras clave que el mensaje activa, en el orden de prioridad que
 * puso el dueño. Formato del campo:
 *   "cotización → Cotización\nperdido → Perdido"
 *
 * Una frase contenida en otra más específica no cuenta: "no me interesa" activa
 * su regla y no la de "me interesa", aunque esta vaya antes en la lista.
 */
export function matchPipelineKeywords(
  text: string,
  pipelineKeywords: string | null
): PipelineKeywordRule[] {
  if (!pipelineKeywords?.trim()) return [];
  const comparable = normalizeComparableText(text);
  const hits: (PipelineKeywordRule & { spans: [number, number][] })[] = [];
  for (const line of pipelineKeywords.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const arrow = trimmed.indexOf("→");
    const colon = trimmed.indexOf(":");
    const reglas = arrow >= 0
      ? [[trimmed.slice(0, arrow), trimmed.slice(arrow + 1)]]
      : colon >= 0
        ? trimmed.slice(colon + 1).split(",").map((keyword) => [keyword, trimmed.slice(0, colon)])
        : [];
    for (const [keyword, stage] of reglas) {
      // "tengo una duda." se escribió con punto en Ajustes; el cliente no lo pone.
      const palabra = normalizeComparableText(keyword ?? "")
        .replace(/^[\s.,;:!?¡¿"']+|[\s.,;:!?¡¿"']+$/gu, "");
      const etapa = (stage ?? "").trim();
      if (!palabra || !etapa) continue;
      const pattern = palabra
        .split(" ")
        .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
        .join("\\s+");
      const spans = [...comparable.matchAll(
        new RegExp(`(?<![\\p{L}\\p{N}_])${pattern}(?![\\p{L}\\p{N}_])`, "gu")
      )].map((match): [number, number] => [match.index, match.index + match[0].length]);
      if (spans.length > 0) hits.push({ keyword: palabra, stage: etapa, spans });
    }
  }
  const all = hits.flatMap((hit) => hit.spans);
  return hits
    .filter((hit) => hit.spans.some(([start, end]) =>
      !all.some(([a, b]) => a <= start && b >= end && b - a > end - start)
    ))
    .map(({ keyword, stage }) => ({ keyword, stage }));
}

/** La etapa de la primera regla activada, o null. */
export function matchesPipelineKeyword(
  text: string,
  pipelineKeywords: string | null
): string | null {
  return matchPipelineKeywords(text, pipelineKeywords)[0]?.stage ?? null;
}
