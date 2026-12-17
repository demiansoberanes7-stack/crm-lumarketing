import { and, desc, eq, lte, or, isNull, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { newId } from "@/lib/db/ids";
import { currentDiagnosticCorrelationId, withDiagnosticCorrelation } from "@/server/diagnostics/context";
import { recordDiagnostic } from "@/server/diagnostics/logger";
import { recordUnifiedAudit } from "@/server/audit/unified";
import { runAgentTurn } from "@/server/ai/pipeline";
import { beginWorkerCycle, finishWorkerCycle, recordJobTiming, registerWorker } from "@/server/observability/metrics";

const POLL_MS = 1_000;
const LEASE_MS = 5 * 60_000;

const workerState = globalThis as typeof globalThis & {
  __agentTurnPoll?: ReturnType<typeof setInterval>;
  __agentTurnTick?: boolean;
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
      runAt: new Date(),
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
  workerState.__agentTurnTick = true;
  const cycleStartedAt = beginWorkerCycle("agent_turn");
  let cycleOk = true;
  let claimedId: string | null = null;
  let jobStartedAt: number | null = null;
  let queueWaitMs = 0;
  try {
    const db = getDb();
    const [candidate] = await db.select().from(schema.agentTurn)
      .where(and(eq(schema.agentTurn.status, "queued"), lte(schema.agentTurn.runAt, now)))
      .limit(1);
    if (!candidate) return;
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
    jobStartedAt = performance.now();
    queueWaitMs = Math.max(0, now.getTime() - candidate.runAt.getTime());

    const existingResponse = await db.select({ id: schema.message.id })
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
      recordJobTiming("agent_turn", queueWaitMs, performance.now() - jobStartedAt, "success");
      return;
    }

    await withDiagnosticCorrelation(
      async () => runAgentTurn(claimed.conversationId),
      claimed.correlationId ?? claimed.id
    );
    await recordUnifiedAudit({
      organizationId: claimed.organizationId,
      actor: { type: "agent", id: claimed.id, label: "agente" },
      action: "agent.turn_completed",
      resourceType: "agent_turn",
      resourceId: claimed.id,
      correlationId: claimed.correlationId ?? claimed.id,
      metadata: { conversationId: claimed.conversationId, sourceMessageId: claimed.sourceMessageId },
    });
    await finishAgentTurn(claimed.id, "completed");
    const [latestInbound] = await db.select({ id: schema.message.id })
      .from(schema.message)
      .where(scoped(
        schema.message.organizationId,
        claimed.organizationId,
        eq(schema.message.conversationId, claimed.conversationId),
        eq(schema.message.direction, "in"),
      ))
      .orderBy(desc(schema.message.createdAt))
      .limit(1);
    if (latestInbound && latestInbound.id !== claimed.sourceMessageId) {
      await enqueueAgentTurn({
        organizationId: claimed.organizationId,
        conversationId: claimed.conversationId,
        sourceMessageId: latestInbound.id,
      });
    }
    recordJobTiming("agent_turn", queueWaitMs, performance.now() - jobStartedAt, "success");
  } catch (error) {
    cycleOk = false;
    if (claimedId) {
      if (jobStartedAt !== null) {
        recordJobTiming("agent_turn", queueWaitMs, performance.now() - jobStartedAt, "retry");
      }
      await getDb().update(schema.agentTurn).set({
        status: "queued",
        lockedUntil: null,
        runAt: new Date(Date.now() + 5_000),
        lastError: error instanceof Error ? error.message.slice(0, 1000) : String(error).slice(0, 1000),
        updatedAt: new Date(),
      }).where(and(eq(schema.agentTurn.id, claimedId), eq(schema.agentTurn.status, "running")));
      const [failedTurn] = await getDb().select().from(schema.agentTurn).where(eq(schema.agentTurn.id, claimedId)).limit(1);
      if (failedTurn) {
        await recordUnifiedAudit({
          organizationId: failedTurn.organizationId,
          actor: { type: "agent", id: failedTurn.id, label: "agente" },
          action: "agent.turn_failed",
          resourceType: "agent_turn",
          resourceId: failedTurn.id,
          result: "failure",
          correlationId: failedTurn.correlationId ?? failedTurn.id,
          metadata: {
            conversationId: failedTurn.conversationId,
            error: error instanceof Error ? error.message.slice(0, 300) : String(error).slice(0, 300),
          },
        });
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
    finishWorkerCycle("agent_turn", cycleStartedAt, { ok: cycleOk });
  }
}

async function finishAgentTurn(id: string, status: "completed" | "failed"): Promise<void> {
  await getDb().update(schema.agentTurn).set({
    status,
    lockedUntil: null,
    completedAt: status === "completed" ? new Date() : null,
    updatedAt: new Date(),
  }).where(eq(schema.agentTurn.id, id));
}

export function agentTurnWorkerReady(): boolean {
  return Boolean(workerState.__agentTurnPoll);
}

export async function startAgentTurnWorker(): Promise<void> {
  if (workerState.__agentTurnPoll) return;
  await recoverPendingAgentTurns();
  registerWorker("agent_turn", POLL_MS);
  void runAgentTurnWorkerOnce();
  workerState.__agentTurnPoll = setInterval(() => void runAgentTurnWorkerOnce(), POLL_MS);
  workerState.__agentTurnPoll.unref?.();
}

export { runAgentTurnWorkerOnce };
