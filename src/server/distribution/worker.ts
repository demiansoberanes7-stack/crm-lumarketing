import { sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { isSuspended } from "@/server/saas/access";
import { beat } from "@/server/worker-health";
import { reassignUnattended } from "./assign";

/** Barrido in-process. Un negocio sin la reasignación encendida cuesta leer su configuración. */
const POLL_MS = 2 * 60_000;

const state = globalThis as typeof globalThis & { __distributionPoll?: ReturnType<typeof setInterval>; __distributionTick?: boolean };

export async function startDistributionWorker(): Promise<void> {
  if (state.__distributionPoll) return;
  state.__distributionPoll = setInterval(() => void runDistributionOnce(), POLL_MS);
  state.__distributionPoll.unref?.();
}

async function runDistributionOnce(): Promise<void> {
  if (state.__distributionTick) return;
  beat("reparto");
  state.__distributionTick = true;
  try {
    const organizations = await getDb().select({ id: schema.organization.id }).from(schema.organization)
      .where(sql`${schema.organization.metadata} like '%"leadDistribution"%'`);
    for (const { id } of organizations) {
      if (await isSuspended(id)) continue;
      await reassignUnattended(id).catch((error) => console.error("[reparto] vuelta fallida para", id, error));
    }
  } catch (error) {
    console.error("[reparto] barrido fallido:", error);
  } finally {
    state.__distributionTick = false;
  }
}
