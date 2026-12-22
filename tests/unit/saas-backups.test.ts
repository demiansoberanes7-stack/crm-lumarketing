import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { backupActionSchema, backupConfigSchema } from "@/lib/admin-backups";
import { parseServiceAccount } from "@/server/backups/google-auth";
import { parseDatabaseUrl } from "@/server/backups/pg-tools";

const root = path.resolve(import.meta.dirname, "..", "..");
const read = (...parts: string[]) => readFileSync(path.join(root, ...parts), "utf8");

describe("respaldos SaaS cifrados y verificables", () => {
  it("valida la configuración owner-only y exige confirmación explícita para restaurar", () => {
    expect(backupConfigSchema.safeParse({
      serviceAccountJson: "x".repeat(60),
      driveFolderId: "folder_123456",
      spreadsheetId: "sheet_12345678901234",
      stagingDatabaseUrl: "postgres://u:p@staging.internal:5432/crm_staging",
      retentionDays: 30,
      enabled: true,
    }).success).toBe(true);
    expect(backupConfigSchema.safeParse({
      serviceAccountJson: "x".repeat(60),
      driveFolderId: "folder_123456",
      spreadsheetId: "sheet_12345678901234",
      stagingDatabaseUrl: "postgres://u:p@staging.internal:5432/crm_staging",
      retentionDays: 30,
      enabled: true,
      sql: "DROP TABLE contact",
    }).success).toBe(false);
    expect(backupActionSchema.safeParse({
      action: "test_restore",
      runId: "sbr_1",
      confirmation: "RESTAURAR_STAGING",
    }).success).toBe(true);
    expect(backupActionSchema.safeParse({
      action: "test_restore",
      runId: "sbr_1",
      confirmation: "sí",
    }).success).toBe(false);
  });

  it("rechaza cuentas de servicio inválidas y URLs de base no PostgreSQL", () => {
    expect(parseServiceAccount("{}")).toBeNull();
    expect(parseServiceAccount(JSON.stringify({ client_email: "x@y.com", private_key: "-----BEGIN PRIVATE KEY-----\nabc" }))).not.toBeNull();
    expect(parseDatabaseUrl("postgres://user:pass@db.internal:5432/crm")).toMatchObject({ host: "db.internal", port: "5432", database: "crm" });
    expect(parseDatabaseUrl("https://example.com")).toBeNull();
  });

  it("bloquea limpieza sin respaldo verificado y protege producción de restauraciones", () => {
    const cleanup = read("src", "app", "api", "admin", "data-cleanup", "route.ts");
    expect(cleanup).toContain("requireVerifiedBackupBeforeCleanup()");
    expect(cleanup).toContain("verified_backup_required");
    const pg = read("src", "server", "backups", "pg-tools.ts");
    expect(pg).toContain("La restauración de prueba está bloqueada: el destino coincide con producción.");
    expect(pg).toContain('"pg_restore"');
    expect(pg).toContain("spawn(");
    expect(pg).toContain("shell: false");
    expect(pg).not.toContain("exec(");
  });

  it("cifra secretos en reposo, usa comandos permitidos y no expone secretos en API", () => {
    const service = read("src", "server", "backups", "service.ts");
    expect(service).toContain("encryptSecret(input.serviceAccountJson)");
    expect(service).toContain("encryptSecret(input.stagingDatabaseUrl)");
    expect(service).toContain('"saas_backup.backup.verified"');
    expect(service).toContain('"saas_backup.restore.staging_tested"');
    const route = read("src", "app", "api", "admin", "backups", "route.ts");
    expect(route).toContain("export const GET = withOwner");
    expect(route).toContain("export const POST = withOwner");
    expect(route).not.toContain("serviceAccountJson,");
    expect(read("Dockerfile")).toContain("postgresql-client");
  });

  it("valida Drive, pestaña Backups y staging antes de guardar y evita duplicados diarios", () => {
    const service = read("src", "server", "backups", "service.ts");
    expect(service).toContain("await verifyDriveAccess(account, input.driveFolderId, input.spreadsheetId)");
    expect(service).toContain("await verifyStagingDatabase(input.stagingDatabaseUrl)");
    expect(service).toContain('eq(schema.saasBackupJob.activeKey, "backup")');
    expect(service).toContain('activeKey: "backup"');
    expect(service).toContain("__saasBackupTick");
    expect(service).toContain("la configuración de respaldo cambió después del último respaldo verificado");
    const drive = read("src", "server", "backups", "google-drive.ts");
    expect(drive).toContain("item.properties?.title === \"Backups\"");
    expect(drive).toContain("application/vnd.google-apps.folder");
    expect(read("drizzle", "0144_saas_backup_jobs.sql")).toContain("CREATE TABLE IF NOT EXISTS saas_backup_job");
    expect(read("drizzle", "0142_saas_backups.sql")).not.toContain("saas_backup_job");
  });
});
