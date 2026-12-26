/** Documentos .md que administración carga para el asistente de consultas. */
export const KNOWLEDGE_MAX_FILES = 10;
export const KNOWLEDGE_MAX_BYTES = 200_000;
/** Lo que cabe en una consulta sin desplazar los datos del CRM. */
export const KNOWLEDGE_MAX_CHARS = 12_000;
const CHUNK_CHARS = 1_500;

export type KnowledgeDocument = { id: string; name: string; bytes: number; updatedAt: string };

const plain = (text: string) => text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const wordsOf = (text: string) => new Set(plain(text).split(/[^a-z0-9]+/).filter((word) => word.length > 3));

/** Parte un documento por títulos y, si una sección es larga, por párrafos. */
export function splitKnowledge(content: string): string[] {
  return content.replace(/\r\n/g, "\n").split(/\n(?=#{1,6}\s)/).flatMap((section) => {
    const chunks: string[] = [];
    let current = "";
    for (const paragraph of section.split(/\n{2,}/)) {
      for (let at = 0; at < paragraph.length || at === 0; at += CHUNK_CHARS) {
        const piece = paragraph.slice(at, at + CHUNK_CHARS);
        if (current && current.length + piece.length > CHUNK_CHARS) { chunks.push(current); current = ""; }
        current = current ? `${current}\n\n${piece}` : piece;
      }
    }
    return [...chunks, current].map((chunk) => chunk.trim()).filter(Boolean);
  });
}

/** Todo si cabe; si no, los trozos que comparten más palabras con la pregunta. */
export function selectKnowledge(documents: { name: string; content: string }[], question: string, limit = KNOWLEDGE_MAX_CHARS): string {
  const chunks = documents.flatMap((document) => splitKnowledge(document.content).map((text) => ({ name: document.name, text })));
  const asked = wordsOf(question);
  const ranked = chunks
    .map((chunk, order) => {
      const words = wordsOf(chunk.text);
      return { ...chunk, order, score: [...asked].filter((word) => words.has(word)).length };
    })
    .sort((a, b) => b.score - a.score || a.order - b.order);
  const chosen: typeof ranked = [];
  let used = 0;
  for (const chunk of ranked) {
    const size = chunk.text.length + chunk.name.length + 20;
    if (used + size > limit) continue;
    used += size;
    chosen.push(chunk);
  }
  return chosen.sort((a, b) => a.order - b.order).map((chunk) => `[Documento: ${chunk.name}]\n${chunk.text}`).join("\n\n");
}
