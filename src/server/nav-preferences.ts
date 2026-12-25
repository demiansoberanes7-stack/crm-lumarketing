import { isInboxTab } from "@/lib/channels";
import {
  EMPTY_NAV_PREFERENCES,
  ADVISOR_SETTINGS_MODULES,
  NAV,
  NAV_FOOTER,
  type NavDevice,
  type NavPreferences,
  type NavRoleVisibility,
} from "@/config/nav";
import { readOrganizationMetadata, updateOrganizationMetadata } from "@/server/organization-metadata";

const KEY = "navPreferences";
const VALID_HREFS = new Set([...NAV, ...NAV_FOOTER, ...ADVISOR_SETTINGS_MODULES].map((item) => item.href));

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
  const devices: Record<string, NavDevice> = {};
  if (typeof raw.devices === "object" && raw.devices !== null) {
    for (const [href, device] of Object.entries(raw.devices)) {
      if (VALID_HREFS.has(href) && href !== "/settings" && (device === "mobile" || device === "desktop")) devices[href] = device;
    }
  }
  return {
    hidden: [...new Set(hidden)],
    labels,
    hideSectionLabels: raw.hideSectionLabels === true,
    hiddenInboxChannels: [...new Set(hiddenInboxChannels)],
    roleVisibility,
    devices,
  };
}

export async function getNavPreferences(organizationId: string): Promise<NavPreferences> {
  const meta = await readOrganizationMetadata(organizationId);
  return meta ? normalizeNavPreferences(meta[KEY]) : EMPTY_NAV_PREFERENCES;
}

export async function saveNavPreferences(
  organizationId: string,
  preferences: NavPreferences
): Promise<void> {
  await updateOrganizationMetadata(organizationId, (meta) => {
    meta[KEY] = normalizeNavPreferences(preferences);
  });
}
