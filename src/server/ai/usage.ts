import { gte, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { featureOn } from "@/server/features";

export type AiSource = "copiloto" | "bandeja" | "inicio" | "laboratorio" | "fotos" | "otro";
export const AI_SOURCE_LABELS: Record<AiSource, string> = { copiloto: "Copiloto", bandeja: "Respuestas en la Bandeja", inicio: "Órdenes en Inicio", laboratorio: "Laboratorio", fotos: "Limpiar fotos", otro: "Otro" };

/** Suma una llamada a la cuenta del día. Nunca lanza ni guarda texto. */
export async function recordAiUsage(entry: { organizationId?: string; source?: AiSource; model: string; ok: boolean; input?: number; output?: number; ms: number }): Promise<void> {
  if (!entry.organizationId || !featureOn("copiloto")) return;
  const t = schema.aiUsage;
  const [failures, input, output, ms] = [entry.ok ? 0 : 1, entry.input ?? 0, entry.output ?? 0, Math.round(entry.ms)];
  try {
    await getDb().insert(t).values({ organizationId: entry.organizationId, day: new Date().toISOString().slice(0, 10), source: entry.source ?? "otro", model: entry.model.slice(0, 120), calls: 1, failures, inputTokens: input, outputTokens: output, elapsedMs: ms })
      .onConflictDoUpdate({
        target: [t.organizationId, t.day, t.source, t.model],
        set: { calls: sql`${t.calls} + 1`, failures: sql`${t.failures} + ${failures}`, inputTokens: sql`${t.inputTokens} + ${input}`, outputTokens: sql`${t.outputTokens} + ${output}`, elapsedMs: sql`${t.elapsedMs} + ${ms}` },
      });
  } catch { /* La cuenta de consumo no debe tumbar una respuesta. */ }
}

export async function aiUsageSummary(organizationId: string, days = 30) {
  const t = schema.aiUsage;
  const from = new Date(Date.now() - (days - 1) * 86_400_000).toISOString().slice(0, 10);
  const sum = (column: unknown) => sql<number>`sum(${column})`.mapWith(Number);
  const rows = await getDb().select({ source: t.source, model: t.model, calls: sum(t.calls), failures: sum(t.failures), inputTokens: sum(t.inputTokens), outputTokens: sum(t.outputTokens), elapsedMs: sum(t.elapsedMs) })
    .from(t).where(scoped(t.organizationId, organizationId, gte(t.day, from))).groupBy(t.source, t.model);
  return { days, rows: rows.map((row) => ({ ...row, label: AI_SOURCE_LABELS[row.source as AiSource] ?? row.source, averageMs: row.calls ? Math.round(row.elapsedMs / row.calls) : 0 })).sort((a, b) => b.calls - a.calls) };
}
