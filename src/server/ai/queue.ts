import { and, asc, desc, eq, lte, or, isNull, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { newId } from "@/lib/db/ids";
import { currentDiagnosticCorrelationId, withDiagnosticCorrelation } from "@/server/diagnostics/context";
import { recordDiagnostic } from "@/server/diagnostics/logger";
import { runAgentTurn } from "@/server/ai/pipeline";
import { hasPendingVoice, noVoicePendingForTurn } from "@/server/voice/queue";
import { beat } from "@/server/worker-health";

const POLL_MS = 1_000;
const LEASE_MS = 5 * 60_000;
const RECOVERY_MS = 60_000;
/** Un turno que lleva media hora fallando se da por perdido: no se reintenta para siempre. */
const GIVE_UP_ATTEMPTS = 8;
const GIVE_UP_MS = 30 * 60_000;

const workerState = globalThis as typeof globalThis & {
  __agentTurnPoll?: ReturnType<typeof setInterval>;
  __agentTurnTick?: boolean;
  __agentTurnRecoveredAt?: number;
};

function isUniqueViolation(error: unknown): boolean {
  const value = error as { code?: unknown; cause?: { code?: unknown } };
  return value.code === "23505" || value.cause?.code === "23505";
}

export async function enqueueAgentTurn(input: {
  organizationId: string;
  conversationId: string;
  sourceMessageId: string;
  correlationId?: string;
  /** Espera antes de responder: lo que el cliente escriba mientras tanto entra en el mismo turno. */
  delayMs?: number;
}): Promise<string> {
  const db = getDb();
  const id = newId("agentTurn");
  try {
    const [inserted] = await db.insert(schema.agentTurn).values({
      id,
      organizationId: input.organizationId,
      conversationId: input.conversationId,
      sourceMessageId: input.sourceMessageId,
      correlationId: input.correlationId ?? currentDiagnosticCorrelationId() ?? null,
      status: "queued",
      runAt: new Date(Date.now() + (input.delayMs ?? 0)),
      createdAt: new Date(),
      updatedAt: new Date(),
    }).onConflictDoNothing().returning({ id: schema.agentTurn.id });
    if (inserted) return inserted.id;
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
  }
  const [existingSource] = await db.select({ id: schema.agentTurn.id })
    .from(schema.agentTurn)
    .where(scoped(
      schema.agentTurn.organizationId,
      input.organizationId,
      eq(schema.agentTurn.sourceMessageId, input.sourceMessageId),
    ))
    .limit(1);
  if (existingSource) return existingSource.id;
  const [existing] = await db.select({ id: schema.agentTurn.id })
    .from(schema.agentTurn)
    .where(scoped(
      schema.agentTurn.organizationId,
      input.organizationId,
      eq(schema.agentTurn.conversationId, input.conversationId),
      sql`${schema.agentTurn.status} IN ('queued', 'running')`
    ))
    .limit(1);
  if (existing) return existing.id;
  throw new Error("No se pudo confirmar el turno IA durable");
}

export async function recoverPendingAgentTurns(now = new Date()): Promise<void> {
  await getDb().update(schema.agentTurn)
    .set({ status: "queued", lockedUntil: null, runAt: now, updatedAt: now })
    .where(and(
      eq(schema.agentTurn.status, "running"),
      or(isNull(schema.agentTurn.lockedUntil), lte(schema.agentTurn.lockedUntil, now)),
    ));
}

async function runAgentTurnWorkerOnce(now = new Date()): Promise<void> {
  if (workerState.__agentTurnTick) return;
  beat("agente");
  workerState.__agentTurnTick = true;
  let claimedId: string | null = null;
  let attempts = 1;
  try {
    // Un reinicio a medio turno lo deja en `running`; mientras siga así, el
    // índice único impide encolar otro y esa conversación se queda muda. Se
    // rescata en cuanto vence su plazo, no solo en el siguiente arranque.
    if (Date.now() - (workerState.__agentTurnRecoveredAt ?? 0) >= RECOVERY_MS) {
      workerState.__agentTurnRecoveredAt = Date.now();
      await recoverPendingAgentTurns(now);
    }
    const db = getDb();
    const [candidate] = await db.select().from(schema.agentTurn)
      // Un turno espera a que terminen las notas de voz de su conversación.
      .where(and(eq(schema.agentTurn.status, "queued"), lte(schema.agentTurn.runAt, now), noVoicePendingForTurn()))
      .orderBy(asc(schema.agentTurn.runAt))
      .limit(1);
    if (!candidate) return;
    if (candidate.attempts >= GIVE_UP_ATTEMPTS && now.getTime() - candidate.createdAt.getTime() >= GIVE_UP_MS) {
      await finishAgentTurn(candidate.id, "failed");
      return;
    }
    const [claimed] = await db.update(schema.agentTurn)
      .set({
        status: "running",
        lockedUntil: new Date(now.getTime() + LEASE_MS),
        attempts: sql`${schema.agentTurn.attempts} + 1`,
        updatedAt: now,
      })
      .where(and(eq(schema.agentTurn.id, candidate.id), eq(schema.agentTurn.status, "queued")))
      .returning();
    if (!claimed) return;
    claimedId = claimed.id;
    attempts = claimed.attempts;

    // Solo en reintentos: un turno que ya respondió antes de caerse no responde
    // dos veces. En el primer intento, una respuesta posterior a este mensaje es
    // la del turno anterior, que no lo había leído.
    const existingResponse = claimed.attempts <= 1 ? [] : await db.select({ id: schema.message.id })
      .from(schema.message)
      .where(scoped(
        schema.message.organizationId,
        claimed.organizationId,
        eq(schema.message.conversationId, claimed.conversationId),
        eq(schema.message.direction, "out"),
        eq(schema.message.aiGenerated, true),
        sql`${schema.message.createdAt} >= (SELECT created_at FROM message WHERE id = ${claimed.sourceMessageId})`,
      ))
      .limit(1);
    if (existingResponse[0]) {
      await finishAgentTurn(claimed.id, "completed");
      return;
    }

    // Lo último que el turno va a leer: solo lo que llegue después pide otro.
    // Un audio que entró justo al reclamar aún no se puede leer: no cuenta.
    const seen = await hasPendingVoice(claimed.organizationId, claimed.conversationId)
      ? null
      : await latestInboundId(claimed.organizationId, claimed.conversationId);
    await withDiagnosticCorrelation(
      async () => runAgentTurn(claimed.conversationId),
      claimed.correlationId ?? claimed.id
    );
    await finishAgentTurn(claimed.id, "completed");
    const latest = await latestInboundId(claimed.organizationId, claimed.conversationId);
    if (latest && latest !== seen) {
      await enqueueAgentTurn({
        organizationId: claimed.organizationId,
        conversationId: claimed.conversationId,
        sourceMessageId: latest,
      });
    }
  } catch (error) {
    if (claimedId) {
      await getDb().update(schema.agentTurn).set({
        status: "queued",
        lockedUntil: null,
        // 5 s, 10 s, 20 s… hasta 5 min: con el proveedor caído, insistir cada
        // 5 s gastaba su límite y retrasaba a las demás conversaciones.
        runAt: new Date(Date.now() + Math.min(300_000, 5_000 * 2 ** (attempts - 1))),
        lastError: error instanceof Error ? error.message.slice(0, 1000) : String(error).slice(0, 1000),
        updatedAt: new Date(),
      }).where(and(eq(schema.agentTurn.id, claimedId), eq(schema.agentTurn.status, "running")));
      const [failedTurn] = await getDb().select().from(schema.agentTurn).where(eq(schema.agentTurn.id, claimedId)).limit(1);
      if (failedTurn) {
        await withDiagnosticCorrelation(() => recordDiagnostic({
          organizationId: failedTurn.organizationId,
          source: "ai",
          code: "ai_failed",
          error,
          metadata: {
            agentTurnId: failedTurn.id,
            conversationId: failedTurn.conversationId,
            sourceMessageId: failedTurn.sourceMessageId,
          },
        }), failedTurn.correlationId ?? failedTurn.id);
      }
    }
    console.error("[agente] recuperación de turno falló:", error);
  } finally {
    workerState.__agentTurnTick = false;
  }
}

async function latestInboundId(organizationId: string, conversationId: string): Promise<string | null> {
  const [row] = await getDb().select({ id: schema.message.id })
    .from(schema.message)
    .where(scoped(
      schema.message.organizationId,
      organizationId,
      eq(schema.message.conversationId, conversationId),
      eq(schema.message.direction, "in"),
    ))
    .orderBy(desc(schema.message.createdAt))
    .limit(1);
  return row?.id ?? null;
}

async function finishAgentTurn(id: string, status: "completed" | "failed"): Promise<void> {
  await getDb().update(schema.agentTurn).set({
    status,
    lockedUntil: null,
    completedAt: status === "completed" ? new Date() : null,
    updatedAt: new Date(),
  }).where(eq(schema.agentTurn.id, id));
}

/** El sondeo nunca lanza: sin base, ni siquiera se puede anotar el fallo del turno. */
function tick(): void {
  void runAgentTurnWorkerOnce().catch((error) => console.error("[agente] falló el ciclo de turnos:", error));
}

export function agentTurnWorkerReady(): boolean {
  return Boolean(workerState.__agentTurnPoll);
}

export async function startAgentTurnWorker(): Promise<void> {
  if (workerState.__agentTurnPoll) return;
  await recoverPendingAgentTurns();
  tick();
  workerState.__agentTurnPoll = setInterval(tick, POLL_MS);
  workerState.__agentTurnPoll.unref?.();
}

export { runAgentTurnWorkerOnce };
