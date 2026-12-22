import { z } from "zod";

export const backupConfigSchema = z.object({
  serviceAccountJson: z.string().min(40).max(20_000),
  driveFolderId: z.string().trim().min(10).max(255).regex(/^[A-Za-z0-9_-]+$/),
  spreadsheetId: z.string().trim().min(20).max(255).regex(/^[A-Za-z0-9_-]+$/),
  stagingDatabaseUrl: z.string().trim().min(20).max(1000),
  retentionDays: z.coerce.number().int().min(7).max(90).default(30),
  enabled: z.boolean().default(true),
}).strict();

export const backupActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("save_config") }).extend(backupConfigSchema.shape).strict(),
  z.object({ action: z.literal("test_connection") }).strict(),
  z.object({ action: z.literal("create_backup") }).strict(),
  z.object({ action: z.literal("test_restore"), runId: z.string().min(1).max(255), confirmation: z.literal("RESTAURAR_STAGING") }).strict(),
  z.object({ action: z.literal("cancel_job"), jobId: z.string().min(1).max(255), confirmation: z.literal("CANCELAR_RESPALDO") }).strict(),
]);
