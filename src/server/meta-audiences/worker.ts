import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { isSuspended } from "@/server/saas/access";
import { beat } from "@/server/worker-health";
import { syncAudiences } from "./service";

/** Cada hora: Meta tarda hasta un día en aplicar un cambio, más seguido no sirve. */
const POLL_MS = 60 * 60_000;

const state = globalThis as typeof globalThis & { __metaAudiencesPoll?: ReturnType<typeof setInterval>; __metaAudiencesTick?: boolean };

export async function startMetaAudiencesWorker(): Promise<void> {
  if (state.__metaAudiencesPoll) return;
  setTimeout(() => void runOnce(), 5 * 60_000).unref?.();
  state.__metaAudiencesPoll = setInterval(() => void runOnce(), POLL_MS);
  state.__metaAudiencesPoll.unref?.();
}

async function runOnce(): Promise<void> {
  if (state.__metaAudiencesTick) return;
  beat("publicos-meta");
  state.__metaAudiencesTick = true;
  try {
    const rows = await getDb().select({ id: schema.integration.organizationId }).from(schema.integration).where(eq(schema.integration.provider, "meta_audiences"));
    for (const { id } of rows) if (!(await isSuspended(id))) await syncAudiences(id);
  } catch (error) {
    console.error("[publicos-meta] barrido fallido:", error);
  } finally {
    state.__metaAudiencesTick = false;
  }
}
