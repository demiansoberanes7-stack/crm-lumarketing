import { eq } from "drizzle-orm";
import { isInboxTab } from "@/lib/channels";
import {
  EMPTY_NAV_PREFERENCES,
  ADVISOR_SETTINGS_MODULES,
  NAV,
  NAV_FOOTER,
  type NavPreferences,
  type NavRoleVisibility,
} from "@/config/nav";
import { getDb, schema } from "@/lib/db";

const KEY = "navPreferences";
const VALID_HREFS = new Set([...NAV, ...NAV_FOOTER, ...ADVISOR_SETTINGS_MODULES].map((item) => item.href));

function parseMetadata(metadata: string | null): Record<string, unknown> {
  if (!metadata) return {};
  try {
    const parsed = JSON.parse(metadata) as unknown;
    return typeof parsed === "object" && parsed !== null
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/** Normaliza lo guardado para que un metadata viejo o manipulado no rompa el menú. */
export function normalizeNavPreferences(value: unknown): NavPreferences {
  const raw = typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : {};
  const hidden = Array.isArray(raw.hidden)
    ? raw.hidden.filter(
        (href): href is string =>
          typeof href === "string" && VALID_HREFS.has(href) && href !== "/settings"
      )
    : [];
  const labels: Record<string, string> = {};
  if (typeof raw.labels === "object" && raw.labels !== null) {
    for (const [href, label] of Object.entries(raw.labels)) {
      if (VALID_HREFS.has(href) && typeof label === "string" && label.trim()) {
        labels[href] = label.trim().slice(0, 60);
      }
    }
  }
  const hiddenInboxChannels = Array.isArray(raw.hiddenInboxChannels)
    ? raw.hiddenInboxChannels.filter(isInboxTab)
    : [];
  const roleVisibility: Record<string, NavRoleVisibility> = {};
  if (typeof raw.roleVisibility === "object" && raw.roleVisibility !== null) {
    for (const [href, visibility] of Object.entries(raw.roleVisibility)) {
      if (
        VALID_HREFS.has(href) &&
        href !== "/settings" &&
        (visibility === "admin" || visibility === "member")
      ) roleVisibility[href] = visibility;
    }
  }
  return {
    hidden: [...new Set(hidden)],
    labels,
    hideSectionLabels: raw.hideSectionLabels === true,
    hiddenInboxChannels: [...new Set(hiddenInboxChannels)],
    roleVisibility,
  };
}

export async function getNavPreferences(organizationId: string): Promise<NavPreferences> {
  const rows = await getDb()
    .select({ metadata: schema.organization.metadata })
    .from(schema.organization)
    .where(eq(schema.organization.id, organizationId))
    .limit(1);
  if (!rows[0]) return EMPTY_NAV_PREFERENCES;
  return normalizeNavPreferences(parseMetadata(rows[0].metadata)[KEY]);
}

export async function saveNavPreferences(
  organizationId: string,
  preferences: NavPreferences
): Promise<void> {
  const db = getDb();
  const rows = await db
    .select({ metadata: schema.organization.metadata })
    .from(schema.organization)
    .where(eq(schema.organization.id, organizationId))
    .limit(1);
  const meta = parseMetadata(rows[0]?.metadata ?? null);
  meta[KEY] = normalizeNavPreferences(preferences);
  await db
    .update(schema.organization)
    .set({ metadata: JSON.stringify(meta) })
    .where(eq(schema.organization.id, organizationId));
}
