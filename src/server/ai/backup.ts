import { z } from "zod";
import { AI_BACKUP_PROVIDERS, AI_PROVIDERS, SERVER_PROVIDER, type AiBackupProvider, type AiBackupSummary, type AiProviderId } from "@/lib/ai/providers";
import { deleteIntegration, getIntegration, saveIntegration } from "@/server/integrations";
import { amendOutcome } from "@/server/providers/health";
import { providerFetch } from "@/server/providers/fetch";

/**
 * IA de respaldo del negocio. Apagada mientras nadie la configure: cambiar de
 * proveedor manda las conversaciones a otra empresa, y eso lo decide el dueño.
 * Se guarda en `integration` (cifrada, AES-256-GCM), así que no pide migración.
 */
const stored = z.object({
  provider: z.enum(AI_BACKUP_PROVIDERS),
  token: z.string().min(1),
  model: z.string().min(1),
  enabled: z.boolean(),
  primary: z.boolean(),
});
export type AiBackup = z.infer<typeof stored>;
export type AiTarget = { baseUrl: string; token: string; model: string };

const serverBase = () => process.env.AI_BACKUP_BASE_URL?.trim().replace(/\/+$/, "") || null;

export function baseUrlOf(provider: AiBackupProvider): string | null {
  return provider === SERVER_PROVIDER ? serverBase() : AI_PROVIDERS[provider].baseUrl;
}

async function read(organizationId: string): Promise<{ backup: AiBackup | null; unreadable: boolean }> {
  const row = await getIntegration(organizationId, "ai_backup");
  const parsed = stored.safeParse(row?.credentials);
  return { backup: parsed.success ? parsed.data : null, unreadable: Boolean(row && !parsed.success) };
}

export const getAiBackup = async (organizationId: string): Promise<AiBackup | null> => (await read(organizationId)).backup;

/** Listo para usarse, o `null`. Nunca lanza: sin respaldo, la IA principal sigue como siempre. */
export async function activeBackup(organizationId: string | undefined): Promise<(AiTarget & { primary: boolean }) | null> {
  if (!organizationId) return null;
  try {
    const backup = await getAiBackup(organizationId);
    const baseUrl = backup?.enabled ? baseUrlOf(backup.provider) : null;
    return backup && baseUrl ? { baseUrl, token: backup.token, model: backup.model, primary: backup.primary } : null;
  } catch {
    return null;
  }
}

/** La clave completa jamás sale de aquí. */
export async function aiBackupSummary(organizationId: string): Promise<AiBackupSummary> {
  const { backup, unreadable } = await read(organizationId);
  return {
    configured: Boolean(backup), unreadable,
    provider: backup?.provider ?? null, model: backup?.model ?? "", last4: backup?.token.slice(-4) ?? null,
    enabled: backup?.enabled ?? false, primary: backup?.primary ?? false,
    options: [
      ...(Object.keys(AI_PROVIDERS) as AiProviderId[]).map((id) => ({ id, label: AI_PROVIDERS[id].label, keysUrl: AI_PROVIDERS[id].keysUrl, modelHint: AI_PROVIDERS[id].modelHint })),
      ...(serverBase() ? [{ id: SERVER_PROVIDER, label: "El configurado en el servidor", keysUrl: null, modelHint: "el nombre exacto del modelo" } as const] : []),
    ],
  };
}

export const saveAiBackup = (organizationId: string, backup: AiBackup) => saveIntegration(organizationId, "ai_backup", backup);
export const removeAiBackup = (organizationId: string) => deleteIntegration(organizationId, "ai_backup");

/**
 * Comprueba antes de guardar lo mismo que se le va a pedir después: que la clave
 * sirva, que el modelo exista y que conteste en JSON. Nunca lanza.
 */
export async function verifyAiBackup(target: AiTarget): Promise<{ ok: true } | { ok: false; reason: string }> {
  try {
    const response = await providerFetch("ai_backup", `${target.baseUrl}/v1/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${target.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: target.model, messages: [{ role: "system", content: "Responde solo un objeto JSON." }, { role: "user", content: 'Prueba de conexión del CRM: responde {"ok":true}' }] }),
      signal: AbortSignal.timeout(30_000),
    }, { probe: true });
    if (response.status === 401 || response.status === 403) return { ok: false, reason: "El proveedor rechazó la clave. Verifica que sea correcta y que siga activa." };
    if (response.status === 429) return { ok: false, reason: "El proveedor alcanzó su límite de uso. Espera un minuto o revisa tu saldo." };
    if (response.status === 400 || response.status === 404) return { ok: false, reason: `El proveedor no reconoce el modelo «${target.model}» o no lo permite con esta clave.` };
    if (!response.ok) return { ok: false, reason: `El proveedor respondió con un error (HTTP ${response.status}). Intenta de nuevo en unos minutos.` };
    const body = (await response.json().catch(() => null)) as { choices?: { message?: { content?: unknown } }[] } | null;
    const content = body?.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.includes("{")) {
      amendOutcome("ai_backup", "incompatible");
      return { ok: false, reason: "El modelo contestó, pero no en el formato que el CRM necesita. Elige otro modelo." };
    }
    return { ok: true };
  } catch {
    return { ok: false, reason: "No se pudo contactar al proveedor. Intenta de nuevo en unos minutos." };
  }
}
