import { isAiConfigured } from "@/lib/env";
import { resolveAiConfig } from "@/lib/ai";
import { getDb, schema } from "@/lib/db";
import { and, desc, eq } from "drizzle-orm";
import { enqueueAgentTurn } from "@/server/ai/queue";

/**
 * Punto de enganche del turno del agente tras la ingesta de un mensaje
 * entrante REAL (las conversaciones del Laboratorio invocan el pipeline
 * directamente, sin debounce).
 */
export async function maybeRunAgentTurn(
  conversationId: string
): Promise<void> {
  const db = getDb();
  const rows = await db.select({ organizationId: schema.conversation.organizationId }).from(schema.conversation).where(eq(schema.conversation.id, conversationId)).limit(1);
  if (!rows[0]) return;
  const aiConfig = await resolveAiConfig(rows[0].organizationId);
  if (!isAiConfigured(aiConfig.token)) {
    console.warn(
      `[agente] sin OPENROUTER_API_TOKEN en el runtime: el mensaje entró y no habrá respuesta (org ${rows[0].organizationId})`
    );
    return;
  }
  const [inbound] = await db.select({ id: schema.message.id })
    .from(schema.message)
    .where(and(
      eq(schema.message.organizationId, rows[0].organizationId),
      eq(schema.message.conversationId, conversationId),
      eq(schema.message.direction, "in"),
    ))
    .orderBy(desc(schema.message.createdAt))
    .limit(1);
  if (!inbound) return;
  await enqueueAgentTurn({
    organizationId: rows[0].organizationId,
    conversationId,
    sourceMessageId: inbound.id,
  });
}
