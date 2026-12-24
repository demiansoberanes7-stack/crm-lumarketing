import type { z } from "zod";
import { and, asc, desc, eq, gt, gte, lt, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { backupSettingsSchema } from "@/lib/admin-backups";
import { encryptSecret, decryptSecret, sealSecret, unsealSecret } from "@/lib/crypto";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { isInstanceOwner } from "@/server/auth/on-signup";
import { ensureSaasBackupSchema } from "./schema";
import { backupOAuthRedirectUri, type DriveCredential } from "./google-auth";
import {
  appendBackupManifest,
  downloadDriveFile,
  ensureBackupDestination,
  pruneOldDriveBackups,
  uploadEncryptedToDrive,
  verifyDriveAccess,
  verifyDriveFile,
} from "./google-drive";
import { createEncryptedDump, isProductionDatabase, parseDatabaseUrl, pgToolsAvailable, restoreEncryptedDump, verifyStagingDatabase } from "./pg-tools";
import { beat } from "@/server/worker-health";

const CONFIG_ID = "default";
const HOUR_MS = 3_600_000;
/** Tras un fallo del respaldo diario se espera esto antes de volver a intentarlo. */
const DAILY_RETRY_MS = 6 * HOUR_MS;
/** El ejecutor externo corre una vez al día; con dos ausencias se da por apagado. */
const EXTERNAL_RUNNER_TTL_MS = 50 * HOUR_MS;

export class NotOperatorError extends Error {}

export async function requireOperator(userId: string): Promise<void> {
  if (!(await isInstanceOwner(userId))) {
    throw new NotOperatorError("Solo quien opera esta instancia puede administrar respaldos.");
  }
}

async function loadConfig() {
  await ensureSaasBackupSchema();
  const [config] = await getDb().select().from(schema.saasBackupConfig)
    .where(eq(schema.saasBackupConfig.id, CONFIG_ID))
    .limit(1);
  return config ?? null;
}

type BackupConfig = NonNullable<Awaited<ReturnType<typeof loadConfig>>>;

/** `null` si nunca se conectó Google o si la llave de cifrado cambió. */
function credentialOf(config: BackupConfig): DriveCredential | null {
  const clientSecret = unsealSecret(config.oauthClientSecret);
  const refreshToken = unsealSecret(config.oauthRefreshToken);
  if (!config.oauthClientId || !clientSecret || !refreshToken) return null;
  return { clientId: config.oauthClientId, clientSecret, refreshToken };
}

function stagingUrlOf(config: BackupConfig): string | null {
  if (!config.stagingDatabaseCipher || !config.stagingDatabaseIv || !config.stagingDatabaseTag) return null;
  try {
    const url = decryptSecret({
      cipher: config.stagingDatabaseCipher,
      iv: config.stagingDatabaseIv,
      tag: config.stagingDatabaseTag,
    });
    return parseDatabaseUrl(url) ? url : null;
  } catch {
    return null;
  }
}

function externalRunnerActive(config: BackupConfig | null): boolean {
  return Boolean(config?.externalRunnerAt && Date.now() - config.externalRunnerAt.getTime() < EXTERNAL_RUNNER_TTL_MS);
}

const NO_RUNNER_MESSAGE =
  "Este servidor no tiene pg_dump/pg_restore y no hay un ejecutor externo activo. Activa el flujo «Respaldo diario» en GitHub.";

async function audit(actorUserId: string, action: string, metadata: Record<string, unknown>) {
  const [user] = await getDb().select({ email: schema.user.email })
    .from(schema.user).where(eq(schema.user.id, actorUserId)).limit(1);
  await getDb().insert(schema.instanceAdminAudit).values({
    id: `iaud_${randomUUID()}`,
    actorUserId,
    actorEmail: user?.email ?? "operador",
    action,
    metadata,
  });
}

export async function getBackupOverview() {
  await ensureSaasBackupSchema();
  const config = await loadConfig();
  const runs = await getDb().select().from(schema.saasBackupRun)
    .orderBy(desc(schema.saasBackupRun.createdAt)).limit(20);
  const jobs = await getDb().select().from(schema.saasBackupJob)
    .orderBy(desc(schema.saasBackupJob.createdAt)).limit(30);
  const latestVerified = runs.find((run) => run.status === "verified" || run.status === "restore_tested") ?? null;
  return {
    pgTools: pgToolsAvailable(),
    externalRunner: externalRunnerActive(config),
    redirectUri: backupOAuthRedirectUri(),
    connected: Boolean(config && credentialOf(config)),
    config: config ? {
      oauthClientId: config.oauthClientId,
      driveFolderId: config.driveFolderId,
      spreadsheetId: config.spreadsheetId,
      stagingConfigured: stagingUrlOf(config) !== null,
      retentionDays: config.retentionDays,
      enabled: config.enabled,
      lastDailyAt: config.lastDailyAt?.toISOString() ?? null,
    } : null,
    jobs: jobs.map((job) => ({
      id: job.id,
      kind: job.kind,
      status: job.status,
      stage: job.stage,
      progress: job.progress,
      backupRunId: job.backupRunId,
      result: job.result,
      failureCode: job.failureCode,
      failureMessage: job.failureMessage,
      attempts: job.attempts,
      createdAt: job.createdAt.toISOString(),
      startedAt: job.startedAt?.toISOString() ?? null,
      finishedAt: job.finishedAt?.toISOString() ?? null,
    })),
    runs: runs.map((run) => ({
      id: run.id,
      kind: run.kind,
      status: run.status,
      sha256: run.sha256,
      plaintextBytes: run.plaintextBytes,
      ciphertextBytes: run.ciphertextBytes,
      driveWebViewLink: run.driveWebViewLink,
      sheetRow: run.sheetRow,
      verifiedAt: run.verifiedAt?.toISOString() ?? null,
      restoreTestedAt: run.restoreTestedAt?.toISOString() ?? null,
      failureCode: run.failureCode,
      failureMessage: run.failureMessage,
      startedAt: run.startedAt.toISOString(),
      finishedAt: run.finishedAt?.toISOString() ?? null,
    })),
    latestVerifiedBackupId: latestVerified?.id ?? null,
  };
}

/** Guarda la conexión ya autorizada y deja lista la carpeta y la hoja en su Drive. */
export async function connectGoogleDrive(actorUserId: string, credential: DriveCredential) {
  await requireOperator(actorUserId);
  const existing = await loadConfig();
  const destination = await ensureBackupDestination(credential, {
    folderId: existing?.driveFolderId ?? "",
    spreadsheetId: existing?.spreadsheetId ?? "",
  });
  const connection = {
    ownerUserId: actorUserId,
    oauthClientId: credential.clientId,
    oauthClientSecret: sealSecret(credential.clientSecret),
    oauthRefreshToken: sealSecret(credential.refreshToken),
    driveFolderId: destination.folderId,
    spreadsheetId: destination.spreadsheetId,
  };
  // `updatedAt` invalida los respaldos anteriores para la prueba de restauración:
  // solo se mueve si el destino cambió, no por renovar el permiso.
  const moved = existing?.driveFolderId !== destination.folderId;
  await getDb().insert(schema.saasBackupConfig)
    .values({ id: CONFIG_ID, ...connection, enabled: true })
    .onConflictDoUpdate({
      target: schema.saasBackupConfig.id,
      set: { ...connection, ...(moved ? { updatedAt: new Date() } : {}) },
    });
  await audit(actorUserId, "saas_backup.google.connected", destination);
}

export async function saveBackupSettings(actorUserId: string, input: z.infer<typeof backupSettingsSchema>) {
  await requireOperator(actorUserId);
  const config = await loadConfig();
  if (!config) throw new Error("Conecta tu cuenta de Google antes de guardar los ajustes.");
  if (input.stagingDatabaseUrl) {
    const staging = parseDatabaseUrl(input.stagingDatabaseUrl);
    if (!staging) throw new Error("La URL de la base de pruebas no es válida.");
    if (isProductionDatabase(input.stagingDatabaseUrl)) {
      throw new Error("La base de pruebas debe ser distinta de producción.");
    }
    if (!(await verifyStagingDatabase(input.stagingDatabaseUrl))) {
      throw new Error("No se pudo conectar a la base de pruebas con la URL indicada.");
    }
  }
  const staging = input.stagingDatabaseUrl ? encryptSecret(input.stagingDatabaseUrl) : null;
  await getDb().update(schema.saasBackupConfig).set({
    retentionDays: input.retentionDays,
    enabled: input.enabled,
    ...(staging ? {
      stagingDatabaseCipher: staging.cipher,
      stagingDatabaseIv: staging.iv,
      stagingDatabaseTag: staging.tag,
    } : {}),
  }).where(eq(schema.saasBackupConfig.id, CONFIG_ID));
  await audit(actorUserId, "saas_backup.settings.saved", {
    retentionDays: input.retentionDays,
    enabled: input.enabled,
    stagingChanged: Boolean(staging),
  });
  return { ok: true };
}

export async function testBackupConnection(actorUserId: string) {
  await requireOperator(actorUserId);
  const config = await loadConfig();
  const credential = config && credentialOf(config);
  if (!config || !credential) throw new Error("Conecta tu cuenta de Google antes de probar.");
  const setup = await verifyDriveAccess(credential, config.driveFolderId, config.spreadsheetId);
  const stagingUrl = stagingUrlOf(config);
  const staging = stagingUrl ? await verifyStagingDatabase(stagingUrl) : null;
  await audit(actorUserId, "saas_backup.connection.test", { folder: setup.folder, sheet: setup.sheet, staging });
  return { ...setup, staging };
}

export async function enqueueBackupJob(actorUserId: string, kind: "manual" | "daily") {
  await requireOperator(actorUserId);
  const config = await loadConfig();
  if (!config || (kind === "daily" && !config.enabled)) throw new Error("Los respaldos automáticos están desactivados.");
  if (!credentialOf(config)) throw new Error("Conecta tu cuenta de Google antes de crear un respaldo.");
  if (!pgToolsAvailable().pgDump && !externalRunnerActive(config)) throw new Error(NO_RUNNER_MESSAGE);
  const jobId = newId("saasBackupJob");
  const runId = newId("saasBackupRun");
  const kindValue = kind === "daily" ? "backup_daily" : "backup_manual";
  const queued = await getDb().transaction(async (tx) => {
    const [active] = await tx.select().from(schema.saasBackupJob)
      .where(eq(schema.saasBackupJob.activeKey, "backup"))
      .limit(1);
    if (active) return { job: active, reused: true };

    await tx.insert(schema.saasBackupRun).values({ id: runId, kind, status: "queued", actorUserId });
    const [job] = await tx.insert(schema.saasBackupJob).values({
      id: jobId,
      kind: kindValue,
      status: "queued",
      backupRunId: runId,
      activeKey: "backup",
      actorUserId,
      stage: "queued",
      progress: 0,
    }).onConflictDoNothing().returning();
    if (!job) {
      await tx.delete(schema.saasBackupRun).where(eq(schema.saasBackupRun.id, runId));
      const [existing] = await tx.select().from(schema.saasBackupJob)
        .where(eq(schema.saasBackupJob.activeKey, "backup"))
        .limit(1);
      if (!existing) throw new Error("No se pudo confirmar el trabajo de respaldo en cola.");
      return { job: existing, reused: true };
    }
    return { job, reused: false };
  });
  if (!queued.reused) await audit(actorUserId, "saas_backup.job.queued", { jobId: queued.job.id, backupRunId: queued.job.backupRunId, kind });
  return { jobId: queued.job.id, backupRunId: queued.job.backupRunId, status: queued.job.status, reused: queued.reused };
}

export async function enqueueRestoreTestJob(actorUserId: string, backupRunId: string) {
  await requireOperator(actorUserId);
  const config = await loadConfig();
  if (!config) throw new Error("No hay configuración de respaldo.");
  if (!stagingUrlOf(config)) throw new Error("Guarda primero la URL de una base de pruebas aislada.");
  if (!pgToolsAvailable().pgRestore && !externalRunnerActive(config)) throw new Error(NO_RUNNER_MESSAGE);
  const [run] = await getDb().select().from(schema.saasBackupRun).where(eq(schema.saasBackupRun.id, backupRunId)).limit(1);
  if (!run || (run.status !== "verified" && run.status !== "restore_tested") || !run.driveFileId || !run.sha256) {
    throw new Error("Solo se puede probar la restauración de un respaldo verificado.");
  }
  if (run.verifiedAt && config.updatedAt && run.verifiedAt.getTime() < config.updatedAt.getTime()) {
    throw new Error("La configuración cambió después de este respaldo; crea uno nuevo antes de probar la restauración.");
  }
  const jobId = newId("saasBackupJob");
  const activeKey = `restore:${backupRunId}`;
  const [job] = await getDb().insert(schema.saasBackupJob).values({
    id: jobId,
    kind: "restore_test",
    status: "queued",
    backupRunId,
    activeKey,
    actorUserId,
    stage: "queued",
    progress: 0,
  }).onConflictDoNothing().returning();
  if (!job) {
    const [existing] = await getDb().select().from(schema.saasBackupJob).where(eq(schema.saasBackupJob.activeKey, activeKey)).limit(1);
    if (existing) return { jobId: existing.id, backupRunId, status: existing.status, reused: true };
    throw new Error("No se pudo confirmar la prueba de restauración en cola.");
  }
  await audit(actorUserId, "saas_backup.restore_test.queued", { jobId, backupRunId });
  return { jobId, backupRunId, status: job.status, reused: false };
}

export async function cancelQueuedBackupJob(actorUserId: string, jobId: string) {
  await requireOperator(actorUserId);
  const [job] = await getDb().update(schema.saasBackupJob)
    .set({ status: "cancelled", stage: "cancelled", progress: 100, activeKey: null, finishedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(schema.saasBackupJob.id, jobId), eq(schema.saasBackupJob.status, "queued")))
    .returning({ id: schema.saasBackupJob.id, kind: schema.saasBackupJob.kind, backupRunId: schema.saasBackupJob.backupRunId });
  if (!job) throw new Error("El trabajo ya empezó o no existe; solo se cancelan trabajos en cola.");
  if (job.kind !== "restore_test" && job.backupRunId) {
    await getDb().update(schema.saasBackupRun).set({ status: "failed", failureCode: "cancelled", failureMessage: "Cancelado antes de iniciar", finishedAt: new Date() }).where(eq(schema.saasBackupRun.id, job.backupRunId));
  }
  await audit(actorUserId, "saas_backup.job.cancelled", { jobId, backupRunId: job.backupRunId });
  return { ok: true, jobId };
}

async function updateJobProgress(jobId: string, stage: string, progress: number): Promise<void> {
  await getDb().update(schema.saasBackupJob)
    .set({ stage, progress: Math.max(0, Math.min(99, progress)), heartbeatAt: new Date(), updatedAt: new Date() })
    .where(and(eq(schema.saasBackupJob.id, jobId), eq(schema.saasBackupJob.status, "running")));
}

export async function createVerifiedBackup(actorUserId: string, kind: "manual" | "daily", runId: string, jobId: string) {
  await requireOperator(actorUserId);
  const config = await loadConfig();
  if (!config || (kind === "daily" && !config.enabled)) throw new Error("Los respaldos automáticos están desactivados.");
  const credential = credentialOf(config);
  if (!credential) throw new Error("La conexión con Google no está disponible; vuelve a conectar la cuenta.");
  const tools = pgToolsAvailable();
  if (!tools.pgDump) throw new Error("pg_dump no está disponible en este entorno; no se creó ningún respaldo.");

  await getDb().update(schema.saasBackupRun)
    .set({ status: "running", startedAt: new Date(), finishedAt: null, failureCode: null, failureMessage: null })
    .where(eq(schema.saasBackupRun.id, runId));
  const tempPath = path.join(tmpdir(), `crm-backup-${runId}.bin`);

  try {
    await updateJobProgress(jobId, "dumping", 5);
    const artifact = await createEncryptedDump(process.env.DATABASE_URL!, tempPath);
    await updateJobProgress(jobId, "uploading", 45);
    const name = `crm-backup-${new Date().toISOString().replace(/[:.]/g, "-")}-${runId}.bin`;
    const uploaded = await uploadEncryptedToDrive({
      credential,
      folderId: config.driveFolderId,
      filePath: tempPath,
      totalBytes: artifact.ciphertextBytes,
      name,
    });
    await updateJobProgress(jobId, "verifying", 75);
    const verified = await verifyDriveFile({
      credential,
      fileId: uploaded.id,
      expectedSha256: artifact.ciphertextSha256,
    });
    if (!verified) throw new Error("El archivo subido a Drive no coincide con el SHA-256 local.");

    await updateJobProgress(jobId, "writing_manifest", 88);
    const sheetRow = await appendBackupManifest({
      credential,
      spreadsheetId: config.spreadsheetId,
      row: [
        runId,
        new Date().toISOString(),
        kind,
        "verified",
        artifact.plaintextSha256,
        artifact.ciphertextSha256,
        artifact.plaintextBytes,
        artifact.ciphertextBytes,
        uploaded.id,
        "AES-256-GCM",
      ],
    });
    if (sheetRow === null) throw new Error("Drive verificó el archivo, pero Sheets no confirmó el manifiesto; el respaldo no queda habilitado para limpieza.");

    await getDb().update(schema.saasBackupRun).set({
      status: "verified",
      sha256: artifact.plaintextSha256,
      plaintextBytes: artifact.plaintextBytes,
      ciphertextBytes: artifact.ciphertextBytes,
      driveFileId: uploaded.id,
      driveWebViewLink: uploaded.webViewLink,
      sheetRow,
      verifiedAt: new Date(),
      finishedAt: new Date(),
    }).where(eq(schema.saasBackupRun.id, runId));

    await pruneOldDriveBackups({
      credential,
      folderId: config.driveFolderId,
      retentionDays: config.retentionDays,
    });
    const cutoff = new Date(Date.now() - config.retentionDays * 86_400_000);
    await getDb().delete(schema.saasBackupRun).where(and(
      lt(schema.saasBackupRun.createdAt, cutoff),
      eq(schema.saasBackupRun.status, "failed")
    )).catch(() => undefined);

    await audit(actorUserId, "saas_backup.backup.verified", {
      runId, kind, sha256: artifact.plaintextSha256, ciphertextBytes: artifact.ciphertextBytes,
    });
    return { ok: true, runId, verified: true };
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "Fallo desconocido";
    await getDb().update(schema.saasBackupRun).set({
      status: "failed",
      failureCode: "backup_failed",
      failureMessage: message.slice(0, 500),
      finishedAt: new Date(),
    }).where(eq(schema.saasBackupRun.id, runId));
    await audit(actorUserId, "saas_backup.backup.failed", { runId, message: message.slice(0, 300) });
    throw cause;
  } finally {
    await rm(tempPath, { force: true }).catch(() => undefined);
  }
}

export async function testRestoreStaging(actorUserId: string, runId: string, jobId: string) {
  await requireOperator(actorUserId);
  const config = await loadConfig();
  if (!config) throw new Error("No hay configuración de respaldo.");
  const credential = credentialOf(config);
  const stagingDatabaseUrl = stagingUrlOf(config);
  if (!credential || !stagingDatabaseUrl) throw new Error("Falta la conexión con Google o la base de pruebas.");
  const tools = pgToolsAvailable();
  if (!tools.pgRestore) throw new Error("pg_restore no está disponible en este entorno.");

  const [run] = await getDb().select().from(schema.saasBackupRun)
    .where(eq(schema.saasBackupRun.id, runId)).limit(1);
  if (!run || (run.status !== "verified" && run.status !== "restore_tested") || !run.driveFileId || !run.sha256) {
    throw new Error("Solo se puede probar la restauración de un respaldo verificado.");
  }
  if (run.verifiedAt && config.updatedAt && run.verifiedAt.getTime() < config.updatedAt.getTime()) {
    throw new Error("La configuración cambió después de este respaldo; crea uno nuevo antes de probar la restauración.");
  }

  const tempPath = path.join(tmpdir(), `crm-restore-${runId}.bin`);
  try {
    await updateJobProgress(jobId, "downloading", 15);
    await downloadDriveFile(credential, run.driveFileId, tempPath);
    await updateJobProgress(jobId, "restoring_staging", 50);
    await restoreEncryptedDump({
      ciphertextPath: tempPath,
      expectedSha256: run.sha256,
      stagingDatabaseUrl,
    });
    await updateJobProgress(jobId, "recording_restore_test", 90);
    await getDb().update(schema.saasBackupRun)
      .set({ status: "restore_tested", restoreTestedAt: new Date() })
      .where(eq(schema.saasBackupRun.id, runId));
    await audit(actorUserId, "saas_backup.restore.staging_tested", { runId });
    return { ok: true, runId, restoreTested: true };
  } finally {
    await rm(tempPath, { force: true }).catch(() => undefined);
    await rm(`${tempPath}.restore`, { force: true }).catch(() => undefined);
  }
}

const workerState = globalThis as typeof globalThis & { __saasBackupPoll?: ReturnType<typeof setInterval>; __saasBackupTick?: boolean };

async function claimBackupJob() {
  const now = new Date();
  return getDb().transaction(async (tx) => {
    const [candidate] = await tx.select().from(schema.saasBackupJob)
      .where(eq(schema.saasBackupJob.status, "queued"))
      .orderBy(asc(schema.saasBackupJob.createdAt))
      .for("update", { skipLocked: true })
      .limit(1);
    if (!candidate) return null;
    const [claimed] = await tx.update(schema.saasBackupJob)
      .set({ status: "running", stage: "starting", progress: 1, attempts: sql`${schema.saasBackupJob.attempts} + 1`, heartbeatAt: now, startedAt: now, updatedAt: now })
      .where(and(eq(schema.saasBackupJob.id, candidate.id), eq(schema.saasBackupJob.status, "queued")))
      .returning();
    return claimed ?? null;
  });
}

export async function runSaasBackupWorkerOnce(): Promise<void> {
  if (workerState.__saasBackupTick) return;
  beat("respaldos");
  workerState.__saasBackupTick = true;
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let claimedJob: Awaited<ReturnType<typeof claimBackupJob>> = null;
  try {
    const now = new Date();
    const stale = new Date(now.getTime() - 15 * 60_000);
    const staleJobs = await getDb().update(schema.saasBackupJob)
      .set({ status: "failed", stage: "worker_interrupted", activeKey: null, failureCode: "worker_interrupted", failureMessage: "El worker dejó de reportar progreso; vuelve a encolar la operación si procede.", finishedAt: now, updatedAt: now })
      .where(and(eq(schema.saasBackupJob.status, "running"), lt(schema.saasBackupJob.heartbeatAt, stale)))
      .returning({ id: schema.saasBackupJob.id, backupRunId: schema.saasBackupJob.backupRunId, kind: schema.saasBackupJob.kind });
    for (const staleJob of staleJobs) {
      if (staleJob.kind !== "restore_test" && staleJob.backupRunId) {
        await getDb().update(schema.saasBackupRun).set({ status: "failed", failureCode: "worker_interrupted", failureMessage: "El worker dejó de reportar progreso.", finishedAt: now }).where(eq(schema.saasBackupRun.id, staleJob.backupRunId));
      }
    }

    // Sin las herramientas aquí, el trabajo se deja en cola para el ejecutor externo.
    if (!pgToolsAvailable().pgDump) return;
    claimedJob = await claimBackupJob();
    if (!claimedJob) return;
    heartbeat = setInterval(() => {
      beat("respaldos");
      void getDb().update(schema.saasBackupJob).set({ heartbeatAt: new Date(), updatedAt: new Date() })
        .where(and(eq(schema.saasBackupJob.id, claimedJob!.id), eq(schema.saasBackupJob.status, "running"))).catch(() => undefined);
    }, 60_000);
    heartbeat.unref?.();

    let result: Record<string, unknown>;
    if (claimedJob.kind === "backup_manual" || claimedJob.kind === "backup_daily") {
      if (!claimedJob.backupRunId) throw new Error("El trabajo no está vinculado a un respaldo.");
      result = await createVerifiedBackup(claimedJob.actorUserId, claimedJob.kind === "backup_daily" ? "daily" : "manual", claimedJob.backupRunId, claimedJob.id);
      if (claimedJob.kind === "backup_daily") {
        await getDb().update(schema.saasBackupConfig).set({ lastDailyAt: new Date() }).where(eq(schema.saasBackupConfig.id, CONFIG_ID));
      }
    } else if (claimedJob.kind === "restore_test") {
      if (!claimedJob.backupRunId) throw new Error("La prueba no está vinculada a un respaldo.");
      result = await testRestoreStaging(claimedJob.actorUserId, claimedJob.backupRunId, claimedJob.id);
    } else {
      throw new Error("Tipo de trabajo de respaldo no soportado.");
    }
    await getDb().update(schema.saasBackupJob)
      .set({ status: "succeeded", stage: "completed", progress: 100, activeKey: null, result, heartbeatAt: null, finishedAt: new Date(), updatedAt: new Date() })
      .where(eq(schema.saasBackupJob.id, claimedJob.id));
  } catch (cause) {
    const message = cause instanceof Error ? cause.message.slice(0, 500) : "Fallo desconocido";
    if (claimedJob) {
      await getDb().update(schema.saasBackupJob)
        .set({ status: "failed", stage: "failed", activeKey: null, failureCode: "backup_job_failed", failureMessage: message, heartbeatAt: null, finishedAt: new Date(), updatedAt: new Date() })
        .where(and(eq(schema.saasBackupJob.id, claimedJob.id), eq(schema.saasBackupJob.status, "running")));
      if (claimedJob.kind !== "restore_test" && claimedJob.backupRunId) {
        await getDb().update(schema.saasBackupRun)
          .set({ status: "failed", failureCode: "backup_job_failed", failureMessage: message, finishedAt: new Date() })
          .where(eq(schema.saasBackupRun.id, claimedJob.backupRunId));
      }
    }
  } finally {
    if (heartbeat) clearInterval(heartbeat);
    workerState.__saasBackupTick = false;
  }
}

export async function startSaasBackupWorker(): Promise<void> {
  if (workerState.__saasBackupPoll) return;
  workerState.__saasBackupPoll = setInterval(() => void runSaasBackupWorkerOnce(), 3_000);
  workerState.__saasBackupPoll.unref?.();
  void runSaasBackupWorkerOnce();
}

/** Encola la política diaria; la ejecución real la hace el worker con lease. */
export async function runDailyBackupOnce(minAgeMs = 24 * HOUR_MS): Promise<boolean> {
  const config = await loadConfig();
  if (!config?.enabled || !credentialOf(config) || !pgToolsAvailable().pgDump) return false;
  if (config.lastDailyAt && Date.now() - config.lastDailyAt.getTime() < minAgeMs) return false;
  // Hostinger reinicia el proceso muchas veces al día: sin esta pausa, un permiso
  // revocado dejaría un respaldo fallido por cada arranque.
  const [recentFailure] = await getDb().select({ id: schema.saasBackupRun.id }).from(schema.saasBackupRun)
    .where(and(
      eq(schema.saasBackupRun.kind, "daily"),
      eq(schema.saasBackupRun.status, "failed"),
      gt(schema.saasBackupRun.createdAt, new Date(Date.now() - DAILY_RETRY_MS))
    )).limit(1);
  if (recentFailure) return false;
  try {
    await enqueueBackupJob(config.ownerUserId, "daily");
    return true;
  } catch {
    return false;
  }
}

/**
 * Una pasada completa desde fuera de la app (GitHub Actions): registra que hay
 * ejecutor, encola el respaldo del día y vacía la cola. Devuelve lo que falló
 * para que el flujo termine en rojo y GitHub avise por correo.
 */
export async function runExternalBackupPass(): Promise<{ configured: boolean; processed: number; failed: number }> {
  const config = await loadConfig();
  if (!config || !credentialOf(config)) return { configured: false, processed: 0, failed: 0 };
  if (!pgToolsAvailable().pgDump) throw new Error("El ejecutor no tiene pg_dump.");
  const startedAt = new Date();
  await getDb().update(schema.saasBackupConfig).set({ externalRunnerAt: startedAt })
    .where(eq(schema.saasBackupConfig.id, CONFIG_ID));
  // Margen para que el retraso habitual del horario de GitHub no salte un día.
  await runDailyBackupOnce(20 * HOUR_MS);

  const queued = async () => (await getDb().select({ id: schema.saasBackupJob.id }).from(schema.saasBackupJob)
    .where(eq(schema.saasBackupJob.status, "queued"))).length;
  for (let pending = await queued(); pending > 0; ) {
    await runSaasBackupWorkerOnce();
    const left = await queued();
    if (left >= pending) break; // otro proceso los está tomando
    pending = left;
  }
  const finished = await getDb().select({ status: schema.saasBackupJob.status }).from(schema.saasBackupJob)
    .where(gte(schema.saasBackupJob.finishedAt, startedAt));
  return {
    configured: true,
    processed: finished.length,
    failed: finished.filter((job) => job.status === "failed").length,
  };
}

export async function requireVerifiedBackupBeforeCleanup(): Promise<void> {
  const config = await loadConfig();
  if (!config || !config.enabled) {
    throw new Error("Bloqueado: no hay un respaldo externo verificado. Configura y verifica un respaldo antes de limpiar datos.");
  }
  const [latest] = await getDb().select().from(schema.saasBackupRun)
    .where(eq(schema.saasBackupRun.status, "restore_tested"))
    .orderBy(desc(schema.saasBackupRun.verifiedAt))
    .limit(1);
  if (!latest || !latest.verifiedAt || !latest.driveFileId || Date.now() - latest.verifiedAt.getTime() > config.retentionDays * 86_400_000) {
    throw new Error("Bloqueado: se requiere un respaldo externo verificado y con restauración probada dentro de la retención.");
  }
  if (config.updatedAt && latest.verifiedAt.getTime() < config.updatedAt.getTime()) {
    throw new Error("Bloqueado: la configuración de respaldo cambió después del último respaldo verificado. Crea y prueba uno nuevo antes de limpiar.");
  }
}
