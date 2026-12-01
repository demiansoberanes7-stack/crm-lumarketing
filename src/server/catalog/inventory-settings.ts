import { eq } from "drizzle-orm";
import { DEFAULT_INVENTORY_MODE, INVENTORY_MODES, type InventoryMode } from "@/lib/inventory-settings";
import { getDb, schema } from "@/lib/db";

const KEY = "inventorySettings";

function parseMetadata(metadata: string | null): Record<string, unknown> {
  if (!metadata) return {};
  try {
    const parsed = JSON.parse(metadata) as unknown;
    return typeof parsed === "object" && parsed !== null ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

function normalizeMode(value: unknown): InventoryMode {
  return typeof value === "string" && (INVENTORY_MODES as readonly string[]).includes(value)
    ? value as InventoryMode
    : DEFAULT_INVENTORY_MODE;
}

export async function getInventoryMode(organizationId: string): Promise<InventoryMode> {
  const rows = await getDb()
    .select({ metadata: schema.organization.metadata })
    .from(schema.organization)
    .where(eq(schema.organization.id, organizationId))
    .limit(1);
  return normalizeMode(parseMetadata(rows[0]?.metadata ?? null)[KEY]);
}

export async function saveInventoryMode(organizationId: string, mode: InventoryMode): Promise<void> {
  const db = getDb();
  const rows = await db
    .select({ metadata: schema.organization.metadata })
    .from(schema.organization)
    .where(eq(schema.organization.id, organizationId))
    .limit(1);
  const metadata = parseMetadata(rows[0]?.metadata ?? null);
  metadata[KEY] = normalizeMode(mode);
  await db
    .update(schema.organization)
    .set({ metadata: JSON.stringify(metadata) })
    .where(eq(schema.organization.id, organizationId));
}
