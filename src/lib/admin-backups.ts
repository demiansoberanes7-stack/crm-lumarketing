import { z } from "zod";

export const backupOAuthStartSchema = z.object({
  clientId: z.string().trim().max(255).regex(/^[\w.-]+\.apps\.googleusercontent\.com$/, "Pega el ID de cliente completo; termina en .apps.googleusercontent.com"),
  clientSecret: z.string().trim().min(10).max(255),
}).strict();

export const backupSettingsSchema = z.object({
  retentionDays: z.coerce.number().int().min(7).max(90).default(30),
  enabled: z.boolean().default(true),
  /** Ausente = no tocar la que ya esté guardada. */
  stagingDatabaseUrl: z.string().trim().min(20).max(1000).optional(),
}).strict();

export const backupActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start_oauth") }).extend(backupOAuthStartSchema.shape).strict(),
  z.object({ action: z.literal("save_settings") }).extend(backupSettingsSchema.shape).strict(),
  z.object({ action: z.literal("test_connection") }).strict(),
  z.object({ action: z.literal("create_backup") }).strict(),
  z.object({ action: z.literal("test_restore"), runId: z.string().min(1).max(255), confirmation: z.literal("RESTAURAR_STAGING") }).strict(),
  z.object({ action: z.literal("cancel_job"), jobId: z.string().min(1).max(255), confirmation: z.literal("CANCELAR_RESPALDO") }).strict(),
]);
