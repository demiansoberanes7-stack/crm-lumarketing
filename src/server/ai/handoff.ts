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

/**
 * Keywords configurables del pipeline. Formato del campo:
 *   "cotización → Cotización\nperdido → Perdido"
 *
 * Devuelve el nombre de la etapa si el texto contiene alguna keyword, o null.
 */
export function matchesPipelineKeyword(
  text: string,
  pipelineKeywords: string | null
): string | null {
  if (!pipelineKeywords?.trim()) return null;
  const comparable = normalizeComparableText(text);
  const lines = pipelineKeywords.split("\n");
  for (const line of lines) {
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
      const palabra = normalizeComparableText((keyword ?? "").trim());
      const etapa = (stage ?? "").trim();
      if (!palabra || !etapa) continue;
      const pattern = palabra
        .split(" ")
        .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
        .join("\\s+");
      if (new RegExp(`(?<![\\p{L}\\p{N}_])${pattern}(?![\\p{L}\\p{N}_])`, "u").test(comparable)) {
        return etapa;
      }
    }
  }
  return null;
}
