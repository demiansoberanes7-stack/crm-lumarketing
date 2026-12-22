import type { z } from "zod";
import { and, asc, desc, eq, lt, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { apiError } from "@/lib/api";
import type { backupConfigSchema } from "@/lib/admin-backups";
import { encryptSecret, decryptSecret } from "@/lib/crypto";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { isInstanceOwner } from "@/server/auth/on-signup";
import { ensureSaasBackupSchema } from "./schema";
import { getGoogleAccessToken, parseServiceAccount, type ServiceAccount } from "./google-auth";
import {
  appendBackupManifest,
  pruneOldDriveBackups,
  uploadEncryptedToDrive,
  verifyDriveAccess,
  verifyDriveFile,
} from "./google-drive";
import { createEncryptedDump, parseDatabaseUrl, pgToolsAvailable, restoreEncryptedDump, verifyStagingDatabase } from "./pg-tools";

const CONFIG_ID = "default";

async function requireOperator(userId: string): Promise<void> {
  if (!(await isInstanceOwner(userId))) {
    throw new Error("Solo quien opera esta instancia puede administrar respaldos.");
  }
}

async function loadConfig() {
  await ensureSaasBackupSchema();
  const [config] = await getDb().select().from(schema.saasBackupConfig)
    .where(eq(schema.saasBackupConfig.id, CONFIG_ID))
    .limit(1);
  return config ?? null;
}

function secretsOf(config: NonNullable<Awaited<ReturnType<typeof loadConfig>>>): {
  account: ServiceAccount;
  stagingDatabaseUrl: string;
} | null {
  const account = parseServiceAccount(decryptSecret({
    cipher: config.serviceAccountCipher,
    iv: config.serviceAccountIv,
    tag: config.serviceAccountTag,
  }));
  let stagingDatabaseUrl = "";
  try {
    stagingDatabaseUrl = decryptSecret({
      cipher: config.stagingDatabaseCipher,
      iv: config.stagingDatabaseIv,
      tag: config.stagingDatabaseTag,
    });
  } catch {
    return null;
  }
  if (!account || !parseDatabaseUrl(stagingDatabaseUrl)) return null;
  return { account, stagingDatabaseUrl };
}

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
    configured: Boolean(config && config.enabled),
    config: config ? {
      driveFolderId: config.driveFolderId,
      spreadsheetId: config.spreadsheetId,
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

export async function saveBackupConfig(actorUserId: string, input: z.infer<typeof backupConfigSchema>) {
  await requireOperator(actorUserId);
  const account = parseServiceAccount(input.serviceAccountJson);
  if (!account) throw new Error("El JSON de la cuenta de servicio no es válido.");
  if (!parseDatabaseUrl(input.stagingDatabaseUrl)) throw new Error("La URL de PostgreSQL de staging no es válida.");
  const production = parseDatabaseUrl(process.env.DATABASE_URL ?? "");
  const staging = parseDatabaseUrl(input.stagingDatabaseUrl);
  if (production && staging && production.host === staging.host && production.port === staging.port && production.database === staging.database) {
    throw new Error("La base de staging debe ser distinta de producción.");
  }
  const setup = await verifyDriveAccess(account, input.driveFolderId, input.spreadsheetId);
  if (!setup.folder || !setup.folderWritable || !setup.sheet || !setup.sheetWritable || !setup.backupsTab) {
    throw new Error(setup.detail);
  }
  if (!(await verifyStagingDatabase(input.stagingDatabaseUrl))) {
    throw new Error("No se pudo conectar a la base de staging con la URL indicada (SELECT 1).");
  }
  const tools = pgToolsAvailable();
  if (!tools.pgDump || !tools.pgRestore) {
    throw new Error("Esta imagen no tiene pg_dump y pg_restore. Despliega la imagen con postgresql-client antes de habilitar respaldos.");
  }

  const serviceAccount = encryptSecret(input.serviceAccountJson);
  const stagingDatabase = encryptSecret(input.stagingDatabaseUrl);
  await ensureSaasBackupSchema();
  const [existing] = await getDb().select({ id: schema.saasBackupConfig.id })
    .from(schema.saasBackupConfig).where(eq(schema.saasBackupConfig.id, CONFIG_ID)).limit(1);

  if (existing) {
    await getDb().update(schema.saasBackupConfig).set({
      ownerUserId: actorUserId,
      serviceAccountCipher: serviceAccount.cipher,
      serviceAccountIv: serviceAccount.iv,
      serviceAccountTag: serviceAccount.tag,
      driveFolderId: input.driveFolderId,
      spreadsheetId: input.spreadsheetId,
      stagingDatabaseCipher: stagingDatabase.cipher,
      stagingDatabaseIv: stagingDatabase.iv,
      stagingDatabaseTag: stagingDatabase.tag,
      retentionDays: input.retentionDays,
      enabled: input.enabled,
      updatedAt: new Date(),
    }).where(eq(schema.saasBackupConfig.id, CONFIG_ID));
  } else {
    await getDb().insert(schema.saasBackupConfig).values({
      id: CONFIG_ID,
      ownerUserId: actorUserId,
      serviceAccountCipher: serviceAccount.cipher,
      serviceAccountIv: serviceAccount.iv,
      serviceAccountTag: serviceAccount.tag,
      driveFolderId: input.driveFolderId,
      spreadsheetId: input.spreadsheetId,
      stagingDatabaseCipher: stagingDatabase.cipher,
      stagingDatabaseIv: stagingDatabase.iv,
      stagingDatabaseTag: stagingDatabase.tag,
      retentionDays: input.retentionDays,
      enabled: input.enabled,
    });
  }
  await audit(actorUserId, "saas_backup.config.saved", {
    driveFolderId: input.driveFolderId,
    spreadsheetId: input.spreadsheetId,
    retentionDays: input.retentionDays,
    enabled: input.enabled,
  });
  return { ok: true };
}

export async function testBackupConnection(actorUserId: string) {
  await requireOperator(actorUserId);
  const config = await loadConfig();
  if (!config) throw new Error("Configura Drive y Sheets antes de probar la conexión.");
  const secrets = secretsOf(config);
  if (!secrets) throw new Error("Las credenciales cifradas no se pudieron abrir; vuelve a configurarlas.");
  const tools = pgToolsAvailable();
  const setup = await verifyDriveAccess(secrets.account, config.driveFolderId, config.spreadsheetId);
  const staging = await verifyStagingDatabase(secrets.stagingDatabaseUrl);
  await audit(actorUserId, "saas_backup.connection.test", {
    drive: setup.drive,
    folder: setup.folder,
    sheet: setup.sheet,
    backupsTab: setup.backupsTab,
    staging,
    pgDump: tools.pgDump,
    pgRestore: tools.pgRestore,
  });
  return { ...setup, staging, pgDump: tools.pgDump, pgRestore: tools.pgRestore };
}

async function downloadDriveFile(account: ServiceAccount, fileId: string, destination: string): Promise<void> {
  const token = await getGoogleAccessToken(account, ["https://www.googleapis.com/auth/drive.file"]);
  const response = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(300_000) }
  );
  if (!response.ok || !response.body) throw new Error("No se pudo descargar el respaldo desde Drive.");
  const { createWriteStream } = await import("node:fs");
  const out = createWriteStream(destination);
  const reader = response.body.getReader();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value && !out.write(Buffer.from(value))) {
      await new Promise<void>((resolve) => out.once("drain", resolve));
    }
  }
  out.end();
  await new Promise<void>((resolve, reject) => {
    out.on("finish", resolve);
    out.on("error", reject);
  });
}

export async function enqueueBackupJob(actorUserId: string, kind: "manual" | "daily") {
  await requireOperator(actorUserId);
  const config = await loadConfig();
  if (!config || (kind === "daily" && !config.enabled)) throw new Error("Los respaldos automáticos están desactivados.");
  const tools = pgToolsAvailable();
  if (!tools.pgDump) throw new Error("pg_dump no está disponible en este entorno; el respaldo no se encoló.");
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
  const tools = pgToolsAvailable();
  if (!tools.pgRestore) throw new Error("pg_restore no está disponible en este entorno.");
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
  const secrets = secretsOf(config);
  if (!secrets) throw new Error("La configuración cifrada no está disponible.");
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
      account: secrets.account,
      folderId: config.driveFolderId,
      filePath: tempPath,
      totalBytes: artifact.ciphertextBytes,
      name,
    });
    await updateJobProgress(jobId, "verifying", 75);
    const verified = await verifyDriveFile({
      account: secrets.account,
      fileId: uploaded.id,
      expectedSha256: artifact.ciphertextSha256,
    });
    if (!verified) throw new Error("El archivo subido a Drive no coincide con el SHA-256 local.");

    await updateJobProgress(jobId, "writing_manifest", 88);
    const sheetRow = await appendBackupManifest({
      account: secrets.account,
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
      account: secrets.account,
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
  const secrets = secretsOf(config);
  if (!secrets) throw new Error("Las credenciales cifradas no están disponibles.");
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
    await downloadDriveFile(secrets.account, run.driveFileId, tempPath);
    await updateJobProgress(jobId, "restoring_staging", 50);
    await restoreEncryptedDump({
      ciphertextPath: tempPath,
      expectedSha256: run.sha256,
      stagingDatabaseUrl: secrets.stagingDatabaseUrl,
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

    claimedJob = await claimBackupJob();
    if (!claimedJob) return;
    heartbeat = setInterval(() => {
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
export async function runDailyBackupOnce(): Promise<boolean> {
  const config = await loadConfig();
  if (!config?.enabled || !pgToolsAvailable().pgDump) return false;
  if (config.lastDailyAt && Date.now() - config.lastDailyAt.getTime() < 86_400_000) return false;
  try {
    await enqueueBackupJob(config.ownerUserId, "daily");
    return true;
  } catch {
    return false;
  }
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

export function backupHttpError(cause: unknown): Response {
  const message = cause instanceof Error ? cause.message : "No se pudo completar la operación de respaldo.";
  if (message.includes("Solo quien opera")) return apiError(403, "not_instance_owner", message);
  return apiError(422, "backup_operation_failed", message);
}
