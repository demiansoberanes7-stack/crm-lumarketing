import type { z } from "zod";
import { and, desc, eq, lt } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { apiError } from "@/lib/api";
import type { backupConfigSchema } from "@/lib/admin-backups";
import { encryptSecret, decryptSecret } from "@/lib/crypto";
import { getDb, schema } from "@/lib/db";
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
import { createEncryptedDump, parseDatabaseUrl, pgToolsAvailable, restoreEncryptedDump } from "./pg-tools";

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
  const drive = await verifyDriveAccess(secrets.account, config.driveFolderId, config.spreadsheetId);
  await getGoogleAccessToken(secrets.account, ["https://www.googleapis.com/auth/drive.metadata.readonly"]);
  await audit(actorUserId, "saas_backup.connection.test", { drive, pgDump: tools.pgDump, pgRestore: tools.pgRestore });
  return { drive, pgDump: tools.pgDump, pgRestore: tools.pgRestore };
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

export async function createVerifiedBackup(actorUserId: string, kind: "manual" | "daily" = "manual") {
  await requireOperator(actorUserId);
  const config = await loadConfig();
  if (!config || !config.enabled) throw new Error("Los respaldos automáticos están desactivados.");
  const secrets = secretsOf(config);
  if (!secrets) throw new Error("La configuración cifrada no está disponible.");
  const tools = pgToolsAvailable();
  if (!tools.pgDump) throw new Error("pg_dump no está disponible en este entorno; no se creó ningún respaldo.");

  const runId = `sbr_${randomUUID()}`;
  const tempPath = path.join(tmpdir(), `crm-backup-${runId}.bin`);
  await getDb().insert(schema.saasBackupRun).values({ id: runId, kind, status: "running", actorUserId });

  try {
    const artifact = await createEncryptedDump(process.env.DATABASE_URL!, tempPath);
    const name = `crm-backup-${new Date().toISOString().replace(/[:.]/g, "-")}-${runId}.bin`;
    const uploaded = await uploadEncryptedToDrive({
      account: secrets.account,
      folderId: config.driveFolderId,
      filePath: tempPath,
      totalBytes: artifact.ciphertextBytes,
      name,
    });
    const verified = await verifyDriveFile({
      account: secrets.account,
      fileId: uploaded.id,
      expectedSha256: artifact.ciphertextSha256,
    });
    if (!verified) throw new Error("El archivo subido a Drive no coincide con el SHA-256 local.");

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

    if (kind === "daily") {
      await getDb().update(schema.saasBackupConfig)
        .set({ lastDailyAt: new Date() })
        .where(eq(schema.saasBackupConfig.id, CONFIG_ID));
    }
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

export async function testRestoreStaging(actorUserId: string, runId: string) {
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

  const tempPath = path.join(tmpdir(), `crm-restore-${runId}.bin`);
  try {
    await downloadDriveFile(secrets.account, run.driveFileId, tempPath);
    await restoreEncryptedDump({
      ciphertextPath: tempPath,
      expectedSha256: run.sha256,
      stagingDatabaseUrl: secrets.stagingDatabaseUrl,
    });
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

export async function runDailyBackupOnce(): Promise<boolean> {
  const config = await loadConfig();
  if (!config || !config.enabled) return false;
  if (config.lastDailyAt && Date.now() - config.lastDailyAt.getTime() < 86_400_000) return false;
  if (!pgToolsAvailable().pgDump) return false;
  try {
    await createVerifiedBackup(config.ownerUserId, "daily");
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
  if (!latest || !latest.verifiedAt || Date.now() - latest.verifiedAt.getTime() > config.retentionDays * 86_400_000) {
    throw new Error("Bloqueado: se requiere un respaldo externo verificado y con restauración probada dentro de la retención.");
  }
}

export function backupHttpError(cause: unknown): Response {
  const message = cause instanceof Error ? cause.message : "No se pudo completar la operación de respaldo.";
  if (message.includes("Solo quien opera")) return apiError(403, "not_instance_owner", message);
  return apiError(422, "backup_operation_failed", message);
}
