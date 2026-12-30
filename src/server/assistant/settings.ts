import { eq } from "drizzle-orm";
import { CAPABILITY_KEYS, effectiveLevel, offMessage, type CapabilityKey, type CapabilityLevels, type Level } from "@/lib/assistant/capabilities";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { featureOn } from "@/server/features";

const t = schema.assistantCapability;

export const assistantOn = () => featureOn("asistente");

/** Con la función apagada en la instancia, Inicio actúa como antes de tener niveles. */
export async function getLevels(organizationId: string): Promise<CapabilityLevels> {
  if (!assistantOn()) return Object.fromEntries(CAPABILITY_KEYS.map((key) => [key, "sola"])) as CapabilityLevels;
  const rows = await getDb().select({ capability: t.capability, level: t.level }).from(t).where(scoped(t.organizationId, organizationId));
  const stored = new Map(rows.map((row) => [row.capability, row.level]));
  return Object.fromEntries(CAPABILITY_KEYS.map((key) => [key, effectiveLevel(key, stored.get(key))])) as CapabilityLevels;
}

export async function saveLevel(organizationId: string, userId: string, capability: CapabilityKey, level: Level): Promise<void> {
  const values = { level, updatedBy: userId, updatedAt: new Date() };
  await getDb().insert(t).values({ organizationId, capability, ...values })
    .onConflictDoUpdate({ target: [t.organizationId, t.capability], set: values, setWhere: eq(t.organizationId, organizationId) });
}

/** El aviso para quien pregunta con las consultas apagadas, o `null` si puede seguir. */
export async function consultingOff(organizationId: string): Promise<string | null> {
  if (!assistantOn()) return null;
  return (await getLevels(organizationId)).consultar === "apagada" ? offMessage("consultar") : null;
}
