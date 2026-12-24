import { DEFAULT_INVENTORY_MODE, INVENTORY_MODES, type InventoryMode } from "@/lib/inventory-settings";
import { readOrganizationMetadata, updateOrganizationMetadata } from "@/server/organization-metadata";

const KEY = "inventorySettings";

function normalizeMode(value: unknown): InventoryMode {
  return typeof value === "string" && (INVENTORY_MODES as readonly string[]).includes(value)
    ? value as InventoryMode
    : DEFAULT_INVENTORY_MODE;
}

export async function getInventoryMode(organizationId: string): Promise<InventoryMode> {
  return normalizeMode((await readOrganizationMetadata(organizationId))?.[KEY]);
}

export async function saveInventoryMode(organizationId: string, mode: InventoryMode): Promise<void> {
  await updateOrganizationMetadata(organizationId, (metadata) => {
    metadata[KEY] = normalizeMode(mode);
  });
}
