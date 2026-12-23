import { isAiConfigured } from "@/lib/env";
import { resolveAiConfig } from "@/lib/ai";
import { getDb, schema } from "@/lib/db";
import { and, desc, eq } from "drizzle-orm";
import {
  agentTurnWorkerReady,
  enqueueAgentTurn,
  runAgentTurnWorkerOnce,
} from "@/server/ai/queue";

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
  // «Espera máxima» (Ajustes → Agente): cuenta desde el PRIMER mensaje de la
  // ráfaga. Sin worker no hay quien despierte el turno después, así que ahí
  // sale de inmediato.
  const [profile] = await db.select({ wait: schema.agentProfile.maxResponseWaitSeconds })
    .from(schema.agentProfile)
    .where(eq(schema.agentProfile.organizationId, rows[0].organizationId))
    .limit(1);
  await enqueueAgentTurn({
    delayMs: agentTurnWorkerReady() ? (profile?.wait ?? 0) * 1000 : 0,
    organizationId: rows[0].organizationId,
    conversationId,
    sourceMessageId: inbound.id,
  });

  // La cola durable es la ruta normal, pero una instancia puede levantar Next
  // mientras el worker falla por una migracion o una conexion temporal a la BD.
  // En ese caso dejar el turno solamente en PostgreSQL hace que la bandeja quede
  // muda para siempre porque ningun poller lo reclamara. El ciclo unico reclama
  // el turno de forma atomica y mantiene la misma proteccion contra duplicados.
  if (!agentTurnWorkerReady()) {
    await runAgentTurnWorkerOnce();
  }
}
