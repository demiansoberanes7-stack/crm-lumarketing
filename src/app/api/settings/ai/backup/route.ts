import { z } from "zod";
import { apiError, parseBody, withOwner } from "@/lib/api";
import { AI_BACKUP_PROVIDERS } from "@/lib/ai/providers";
import { aiBackupSummary, baseUrlOf, getAiBackup, removeAiBackup, saveAiBackup, verifyAiBackup } from "@/server/ai/backup";

export const dynamic = "force-dynamic";

/** IA de respaldo (solo owner). La clave nunca vuelve completa: solo sus últimos cuatro. */
export const GET = withOwner(async (session) => Response.json({ backup: await aiBackupSummary(session.organizationId) }));

const putSchema = z.object({
  provider: z.enum(AI_BACKUP_PROVIDERS),
  model: z.string().trim().min(1, "Escribe el modelo").max(120),
  /** Vacío: conserva la guardada, si el proveedor es el mismo. */
  token: z.string().trim().max(512).optional(),
}).strict();

/** Guarda solo si la prueba real pasa. Queda activo como respaldo, nunca como principal. */
export const PUT = withOwner(async (session, req: Request) => {
  const body = await parseBody(req, putSchema);
  if (!body.ok) return body.response;
  const { provider, model } = body.data;
  const baseUrl = baseUrlOf(provider);
  if (!baseUrl) return apiError(422, "provider_unavailable", "Ese proveedor no está configurado en el servidor.");
  const previous = await getAiBackup(session.organizationId);
  const token = body.data.token || (previous?.provider === provider ? previous.token : "");
  if (!token) return apiError(422, "missing_token", "Escribe la clave de este proveedor.");
  const check = await verifyAiBackup({ baseUrl, token, model });
  if (!check.ok) return apiError(422, "verification_failed", check.reason);
  await saveAiBackup(session.organizationId, { provider, model, token, enabled: previous?.enabled ?? true, primary: previous?.provider === provider ? previous.primary : false });
  return Response.json({ backup: await aiBackupSummary(session.organizationId) });
});

const patchSchema = z.object({ enabled: z.boolean().optional(), primary: z.boolean().optional() }).strict();

/** Activar, desactivar o intercambiar con el principal. Activar vuelve a comprobar la conexión. */
export const PATCH = withOwner(async (session, req: Request) => {
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;
  const backup = await getAiBackup(session.organizationId);
  if (!backup) return apiError(404, "not_found", "Primero guarda un proveedor de respaldo.");
  const next = { ...backup, ...body.data };
  if (!next.enabled) next.primary = false;
  if ((next.enabled && !backup.enabled) || (next.primary && !backup.primary)) {
    const baseUrl = baseUrlOf(next.provider);
    const check = baseUrl ? await verifyAiBackup({ baseUrl, token: next.token, model: next.model }) : { ok: false as const, reason: "Ese proveedor ya no está configurado en el servidor." };
    if (!check.ok) return apiError(422, "verification_failed", check.reason);
  }
  await saveAiBackup(session.organizationId, next);
  return Response.json({ backup: await aiBackupSummary(session.organizationId) });
});

export const DELETE = withOwner(async (session) => {
  await removeAiBackup(session.organizationId);
  return Response.json({ backup: await aiBackupSummary(session.organizationId) });
});
