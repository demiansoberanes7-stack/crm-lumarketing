import { randomUUID } from "node:crypto";
import { and, eq, exists, gt, inArray, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { getEnv, isTranscriptionEnabled } from "@/lib/env";
import { transcribeAudio, type TranscriptionResult } from "@/server/ai/transcribe";
import { recordDiagnostic } from "@/server/diagnostics/logger";
import { safeDiagnosticText } from "@/server/diagnostics/redact";
import { publish } from "@/server/events/bus";
import { VOICE_MARKER, voiceMessageText } from "@/server/voice/notes";
import { ensureAssetAvailable, readMediaFile } from "@/server/whatsapp/media";
import { beat } from "@/server/worker-health";

/**
 * Cola durable de notas de voz. Vive en PostgreSQL como las demás: un reinicio
 * a media transcripción no pierde el audio, y ningún audio lento detiene la
 * entrada de los otros mensajes.
 */
const POLL_MS = 1_000;
const CONCURRENCY = 2;
/** Descarga (50 s) + dos intentos al proveedor (90 s), con margen. */
const LEASE_MS = 3 * 60_000;
const MAX_ATTEMPTS = 4;
const RETRY_MS = [3_000, 10_000, 30_000];
/** El cliente está esperando: pasado este plazo se le pide repetir o escribir. */
const DEADLINE_MS = 2 * 60_000;
/** Tope que un turno del agente espera a un audio, aunque la cola se detenga. */
const AGENT_WAIT_MS = 5 * 60_000;
const FLOW_MAX_AGE_MS = 24 * 60 * 60_000;

type Job = typeof schema.voiceTranscription.$inferSelect;
type FinalStatus = "completed" | "uncertain" | "no_speech" | "failed";

const state = globalThis as typeof globalThis & {
  __voicePoll?: ReturnType<typeof setInterval>;
  __voiceActive?: number;
};

const t = schema.voiceTranscription;

export async function enqueueVoiceTranscription(input: {
  organizationId: string;
  conversationId: string;
  messageId: string;
  assetId: string;
  autoReply: boolean;
}): Promise<void> {
  // La hora la pone la app, igual que en `claim`: con el reloj de la base un
  // desfase dejaría el audio esperando.
  const now = new Date();
  await getDb().transaction(async (tx) => {
    const [job] = await tx
      .insert(t)
      .values({ id: newId("voiceTranscription"), ...input, runAt: now, requestedAt: now })
      .onConflictDoNothing({ target: [t.assetId] })
      .returning({ id: t.id });
    if (!job) return; // reentrega: el audio ya está en la cola o ya se procesó
    await markProcessing(tx, input);
  });
  wake();
}

/**
 * Reintento pedido por una persona. No despierta al agente ni a los flujos: el
 * cliente ya recibió una respuesta y contestarle de nuevo lo confundiría.
 */
export async function retryVoiceTranscription(input: {
  organizationId: string;
  conversationId: string;
  messageId: string;
  assetId: string;
}): Promise<boolean> {
  const now = new Date();
  const queued = await getDb().transaction(async (tx) => {
    const [job] = await tx
      .insert(t)
      .values({ id: newId("voiceTranscription"), ...input, trigger: "manual", runAt: now, requestedAt: now })
      .onConflictDoUpdate({
        target: [t.assetId],
        set: {
          trigger: "manual",
          autoReply: false,
          status: "pending",
          attempts: 0,
          runAt: now,
          requestedAt: now,
          lockedUntil: null,
          lockToken: null,
          errorCode: null,
          finishedAt: null,
        },
        setWhere: and(
          eq(t.organizationId, input.organizationId),
          inArray(t.status, ["failed", "uncertain", "no_speech"])
        ),
      })
      .returning({ id: t.id });
    if (!job) return false;
    await markProcessing(tx, input);
    return true;
  });
  if (queued) {
    await publishMessage(input.organizationId, input.messageId);
    wake();
  }
  return queued;
}

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

async function markProcessing(
  tx: Tx,
  input: { organizationId: string; messageId: string; assetId: string }
): Promise<void> {
  await tx
    .update(schema.mediaAsset)
    .set({ transcriptionStatus: "pending", updatedAt: new Date() })
    .where(scoped(schema.mediaAsset.organizationId, input.organizationId, eq(schema.mediaAsset.id, input.assetId)));
  await setVoiceText(tx, input, VOICE_MARKER.pending);
}

/** Solo pisa un texto vacío o puesto por el sistema, nunca lo que alguien escribió. */
async function setVoiceText(
  tx: Tx,
  input: { organizationId: string; messageId: string },
  text: string
): Promise<void> {
  await tx
    .update(schema.message)
    .set({ text })
    .where(scoped(
      schema.message.organizationId,
      input.organizationId,
      eq(schema.message.id, input.messageId),
      sql`(${schema.message.text} is null or btrim(${schema.message.text}) = '' or ${schema.message.text} like '[Nota de voz%')`
    ));
}

/** Audio de esta conversación que el agente debe esperar antes de contestar. */
function waitingVoice(organizationId: unknown, conversationId: unknown) {
  return and(
    sql`${t.organizationId} = ${organizationId}`,
    sql`${t.conversationId} = ${conversationId}`,
    eq(t.trigger, "inbound"),
    inArray(t.status, ["pending", "running"]),
    gt(t.requestedAt, new Date(Date.now() - AGENT_WAIT_MS))
  );
}

/** Condición SQL para la cola del agente: su conversación no espera un audio. */
export function noVoicePendingForTurn() {
  if (!isTranscriptionEnabled()) return undefined;
  return sql`not ${exists(
    getDb()
      .select({ one: sql`1` })
      .from(t)
      .where(waitingVoice(schema.agentTurn.organizationId, schema.agentTurn.conversationId))
  )}`;
}

export async function hasPendingVoice(organizationId: string, conversationId: string): Promise<boolean> {
  if (!isTranscriptionEnabled()) return false;
  const [row] = await getDb().select({ id: t.id }).from(t)
    .where(waitingVoice(organizationId, conversationId)).limit(1);
  return Boolean(row);
}

async function claim(now: Date): Promise<Job | null> {
  const at = sql.param(now, t.runAt);
  const candidate = sql`(
    select ${t.id} from ${t}
    where (${t.status} = 'pending' and ${t.runAt} <= ${at})
      or (${t.status} = 'running' and ${t.lockedUntil} <= ${at})
    order by ${t.runAt}
    limit 1 for update skip locked
  )`;
  const [job] = await getDb()
    .update(t)
    .set({
      status: "running",
      lockToken: randomUUID(),
      lockedUntil: new Date(now.getTime() + LEASE_MS),
      attempts: sql`${t.attempts} + 1`,
    })
    .where(eq(t.id, candidate))
    .returning();
  return job ?? null;
}

const owned = (job: Job) =>
  scoped(t.organizationId, job.organizationId, eq(t.id, job.id), eq(t.status, "running"), eq(t.lockToken, job.lockToken!));

type Outcome = { result: TranscriptionResult | null; errorCode: string | null; retryable: boolean; retryAfterMs?: number; providerMs: number | null };

async function transcribeJob(job: Job): Promise<Outcome> {
  const failed = (errorCode: string, retryable: boolean): Outcome =>
    ({ result: null, errorCode, retryable, providerMs: null });

  const asset = await ensureAssetAvailable(job.organizationId, job.assetId);
  if (!asset?.storagePath) return failed("download_failed", true);
  let data: Buffer;
  try {
    data = await readMediaFile(job.organizationId, job.assetId);
  } catch {
    return failed("file_missing", false);
  }
  const startedAt = Date.now();
  const result = await transcribeAudio({ data, mimeType: asset.mimeType, fileName: asset.fileName });
  return {
    result,
    errorCode: result.ok ? null : result.status,
    retryable: !result.ok && result.retryable,
    ...(result.ok ? {} : { retryAfterMs: result.retryAfterMs }),
    providerMs: Date.now() - startedAt,
  };
}

/** Milisegundos hasta el siguiente intento, o null si ya no conviene insistir. */
export function nextRetryDelay(
  attempts: number,
  requestedAt: Date,
  retryAfterMs: number | undefined,
  now = Date.now()
): number | null {
  if (attempts >= MAX_ATTEMPTS) return null;
  const delay = Math.max(RETRY_MS[attempts - 1] ?? RETRY_MS[RETRY_MS.length - 1]!, retryAfterMs ?? 0);
  return now + delay - requestedAt.getTime() > DEADLINE_MS ? null : delay;
}

async function settle(job: Job, outcome: Outcome): Promise<void> {
  const { result } = outcome;
  const status: FinalStatus = !result?.ok
    ? "failed"
    : result.noSpeech ? "no_speech" : result.uncertain ? "uncertain" : "completed";
  const transcript = result?.ok && result.text ? result.text : null;

  const saved = await getDb().transaction(async (tx) => {
    // El candado confirma que otro proceso no retomó el trabajo entretanto.
    const [row] = await tx.update(t).set({
      status,
      lockedUntil: null,
      lockToken: null,
      errorCode: outcome.errorCode,
      model: getEnv().TRANSCRIPTION_MODEL.slice(0, 120),
      language: result?.ok ? result.language : null,
      confidence: result?.ok ? result.confidence : null,
      durationSeconds: result?.ok ? result.durationSeconds : null,
      providerMs: outcome.providerMs,
      finishedAt: new Date(),
    }).where(owned(job)).returning({ id: t.id });
    if (!row) return false;
    await tx.update(schema.mediaAsset)
      .set({ transcript, transcriptionStatus: status, updatedAt: new Date() })
      .where(scoped(schema.mediaAsset.organizationId, job.organizationId, eq(schema.mediaAsset.id, job.assetId)));
    await setVoiceText(tx, job, voiceMessageText(status, transcript));
    return true;
  });
  if (!saved) return;

  if (status === "failed") {
    await recordDiagnostic({
      organizationId: job.organizationId,
      source: "voice",
      code: "transcription_failed",
      severity: "warning",
      metadata: { messageId: job.messageId, reason: outcome.errorCode, attempts: job.attempts },
    });
  }
  await publishMessage(job.organizationId, job.messageId);
  if (status === "completed" && transcript && job.autoReply) await runFlows(job, transcript);
  // Con su propio sondeo, el agente retoma solo el turno que esperaba.
  const { agentTurnWorkerReady, runAgentTurnWorkerOnce } = await import("@/server/ai/queue");
  if (!agentTurnWorkerReady()) await runAgentTurnWorkerOnce();
}

async function runFlows(job: Job, text: string): Promise<void> {
  if (Date.now() - job.requestedAt.getTime() > FLOW_MAX_AGE_MS) return;
  const [conversation] = await getDb()
    .select({ contactId: schema.conversation.contactId })
    .from(schema.conversation)
    .where(scoped(schema.conversation.organizationId, job.organizationId, eq(schema.conversation.id, job.conversationId)))
    .limit(1);
  if (!conversation) return;
  const { runFlowsForMessage } = await import("@/server/automation-flows/service");
  void runFlowsForMessage({
    organizationId: job.organizationId,
    conversationId: job.conversationId,
    contactId: conversation.contactId,
    text,
  }).catch((error) =>
    console.error("[automation-flows] falló la evaluación de una nota de voz:", safeDiagnosticText(String(error))));
}

async function publishMessage(organizationId: string, messageId: string): Promise<void> {
  const [row] = await getDb()
    .select({ message: schema.message, media: schema.mediaAsset })
    .from(schema.message)
    .leftJoin(schema.mediaAsset, eq(schema.message.mediaAssetId, schema.mediaAsset.id))
    .where(scoped(schema.message.organizationId, organizationId, eq(schema.message.id, messageId)))
    .limit(1);
  if (!row) return;
  const { serializeMessage } = await import("@/server/inbox/ingest");
  const { conversationId } = row.message;
  publish(organizationId, {
    type: "message.updated",
    data: { conversationId, message: serializeMessage(row.message, row.media) },
  });
  publish(organizationId, { type: "conversation.updated", data: { conversation: { id: conversationId } } });
}

/** Procesa a lo más un audio. Devuelve true si había trabajo. */
export async function runVoiceWorkerOnce(now = new Date()): Promise<boolean> {
  beat("voz");
  const job = await claim(now);
  if (!job) return false;
  let outcome: Outcome;
  if (job.attempts > MAX_ATTEMPTS) {
    // Solo se llega aquí si el proceso murió a media transcripción cada vez.
    outcome = { result: null, errorCode: "interrupted", retryable: false, providerMs: null };
  } else {
    try {
      outcome = await transcribeJob(job);
    } catch (error) {
      console.error(`[voz] falló el audio ${job.assetId}:`, safeDiagnosticText(String(error)));
      outcome = { result: null, errorCode: "internal_error", retryable: true, providerMs: null };
    }
  }
  const delay = outcome.retryable ? nextRetryDelay(job.attempts, job.requestedAt, outcome.retryAfterMs) : null;
  if (delay === null) {
    await settle(job, outcome);
  } else {
    await getDb().update(t).set({
      status: "pending",
      runAt: new Date(Date.now() + delay),
      lockedUntil: null,
      lockToken: null,
      errorCode: outcome.errorCode,
    }).where(owned(job));
  }
  beat("voz");
  return true;
}

async function drain(): Promise<void> {
  if ((state.__voiceActive ?? 0) >= CONCURRENCY) return;
  state.__voiceActive = (state.__voiceActive ?? 0) + 1;
  try {
    while (await runVoiceWorkerOnce());
  } catch (error) {
    console.error("[voz] falló el ciclo de la cola:", safeDiagnosticText(String(error)));
  } finally {
    state.__voiceActive -= 1;
  }
}

/** Sin sondeo (el worker no pudo arrancar) el audio se procesa igual al llegar. */
function wake(): void {
  setImmediate(() => void drain());
}

export async function startVoiceWorker(): Promise<void> {
  if (state.__voicePoll) return;
  if (!isTranscriptionEnabled()) {
    await closeAbandoned();
    return;
  }
  void drain();
  state.__voicePoll = setInterval(() => void drain(), POLL_MS);
  state.__voicePoll.unref?.();
}

/** Al apagar la bandera, lo que quedó en cola no debe verse «transcribiendo» para siempre. */
async function closeAbandoned(): Promise<void> {
  const pending = await getDb().select().from(t).where(inArray(t.status, ["pending", "running"]));
  for (const job of pending) {
    await getDb().transaction(async (tx) => {
      await tx.update(t)
        .set({ status: "failed", errorCode: "disabled", lockedUntil: null, lockToken: null, finishedAt: new Date() })
        .where(scoped(t.organizationId, job.organizationId, eq(t.id, job.id)));
      await tx.update(schema.mediaAsset)
        .set({ transcriptionStatus: "failed", updatedAt: new Date() })
        .where(scoped(schema.mediaAsset.organizationId, job.organizationId, eq(schema.mediaAsset.id, job.assetId)));
      await setVoiceText(tx, job, VOICE_MARKER.failed);
    });
  }
}
