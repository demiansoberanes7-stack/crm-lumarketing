import { and, eq, isNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import {
  readOrganizationMetadata,
  updateOrganizationMetadata,
  type OrganizationMetadata,
} from "@/server/organization-metadata";
import {
  DEFAULT_BUSINESS_SETTINGS,
  normalizeBusinessSettings,
  type BusinessSettings,
} from "@/lib/business-settings";
import { zonedDateInput } from "@/lib/dates";

type Reader = Pick<ReturnType<typeof getDb>, "select">;

async function settingsFrom(
  db: Reader,
  organizationId: string,
  metadata: OrganizationMetadata
): Promise<BusinessSettings> {
  const stored = metadata.businessSettings as Partial<BusinessSettings> | undefined;
  if (stored?.timezone) return normalizeBusinessSettings(stored);
  // La agenda solo se consulta cuando el negocio aún no guardó su zona horaria.
  const [calendar] = await db
    .select({ timezone: schema.calendarSettings.timezone })
    .from(schema.calendarSettings)
    .where(and(
      eq(schema.calendarSettings.organizationId, organizationId),
      isNull(schema.calendarSettings.userId)
    ))
    .limit(1);
  return normalizeBusinessSettings({ ...stored, timezone: calendar?.timezone });
}

export async function getBusinessSettings(
  organizationId: string
): Promise<BusinessSettings> {
  const metadata = await readOrganizationMetadata(organizationId);
  return metadata ? settingsFrom(getDb(), organizationId, metadata) : DEFAULT_BUSINESS_SETTINGS;
}

/**
 * Guarda SOLO lo que cambia, sobre lo último guardado. Datos, logo, ficha y
 * agenda se editan desde pantallas distintas: ninguna debe devolver a la base
 * una copia vieja de lo que guardó otra.
 */
export async function saveBusinessSettings(
  organizationId: string,
  change: Partial<BusinessSettings> | ((current: BusinessSettings) => Partial<BusinessSettings>)
): Promise<void> {
  let moved: string | null = null;
  await updateOrganizationMetadata(organizationId, async (metadata, tx) => {
    const current = await settingsFrom(tx, organizationId, metadata);
    const patch = typeof change === "function" ? change(current) : change;
    const normalized = normalizeBusinessSettings({ ...current, ...patch });
    metadata.businessSettings = normalized;
    await tx.update(schema.calendarSettings)
      .set({ timezone: normalized.timezone, updatedAt: new Date() })
      .where(and(
        eq(schema.calendarSettings.organizationId, organizationId),
        isNull(schema.calendarSettings.userId)
      ));
    moved = normalized.timezone === current.timezone ? null : normalized.timezone;
  });
  // «A las 9» sigue siendo a las 9 de la zona nueva.
  if (moved) await (await import("@/server/reminders/service")).rescheduleReminders(organizationId, moved);
}

/** `YYYY-MM-DD` de hoy en la zona horaria de este negocio. */
export async function businessToday(organizationId: string, now = new Date()): Promise<string> {
  return zonedDateInput(now, (await getBusinessSettings(organizationId)).timezone);
}
