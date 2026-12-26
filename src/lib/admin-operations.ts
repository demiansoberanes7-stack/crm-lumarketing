import { z } from "zod";

export const ADMIN_INTEGRATION_PROVIDERS = ["meta_ads", "google_ads", "ga4"] as const;

/** Inputs the SaaS console may execute; no command, SQL, or arbitrary payloads. */
export const operationSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("test_integration"),
    organizationId: z.string().min(1).max(255),
    provider: z.enum(ADMIN_INTEGRATION_PROVIDERS),
  }).strict(),
  z.object({
    action: z.literal("reprocess_failed_webhook"),
    organizationId: z.string().min(1).max(255),
    eventId: z.string().min(1).max(255),
    confirmation: z.literal("REPROCESSAR"),
  }).strict(),
  z.object({
    action: z.literal("discard_failed_webhook"),
    organizationId: z.string().min(1).max(255),
    eventId: z.string().min(1).max(255),
    confirmation: z.literal("DESCARTAR"),
  }).strict(),
  z.object({
    action: z.literal("cancel_queued_job"),
    organizationId: z.string().min(1).max(255),
    queue: z.enum(["turno_ia", "automatizacion"]),
    jobId: z.string().min(1).max(255),
    confirmation: z.literal("CANCELAR"),
  }).strict(),
]);

/** Vaciar el registro no pertenece a un negocio: va aparte. */
export const clearActivitySchema = z.object({
  action: z.literal("clear_activity"),
  confirmation: z.literal("BORRAR"),
}).strict();

/** Las entradas a otros negocios se conservan este tiempo aunque se vacíe el registro. */
export const ACCESS_LOG_DAYS = 90;
