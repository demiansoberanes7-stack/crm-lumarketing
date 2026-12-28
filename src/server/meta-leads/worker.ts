import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { syncMetaLeads } from "@/server/meta-leads/sync";
import { beat } from "@/server/worker-health";

/**
 * Barrido in-process, como el de Meta Ads: sin configuración guardada no hace
 * nada. Dos minutos: contestar rápido a un formulario es lo que más pesa, y con
 * el contador de cada formulario una vuelta sin novedades son dos consultas.
 */
const POLL_MS = 2 * 60_000;

const workerState = globalThis as typeof globalThis & {
  __metaLeadsPoll?: ReturnType<typeof setInterval>;
  __metaLeadsTick?: boolean;
};

export async function startMetaLeadsWorker(): Promise<void> {
  if (workerState.__metaLeadsPoll) return;
  setTimeout(() => void runMetaLeadsWorkerOnce(), 60_000).unref?.();
  workerState.__metaLeadsPoll = setInterval(() => void runMetaLeadsWorkerOnce(), POLL_MS);
  workerState.__metaLeadsPoll.unref?.();
}

async function runMetaLeadsWorkerOnce(): Promise<void> {
  if (workerState.__metaLeadsTick) return;
  beat("formularios-meta");
  workerState.__metaLeadsTick = true;
  try {
    const organizations = await getDb()
      .select({ id: schema.integration.organizationId })
      .from(schema.integration)
      .where(eq(schema.integration.provider, "meta_leads"));
    for (const { id } of organizations) {
      await syncMetaLeads(id).catch((error) => console.error("[meta-leads] vuelta fallida para", id, error));
    }
  } catch (error) {
    console.error("[meta-leads] barrido fallido:", error);
  } finally {
    workerState.__metaLeadsTick = false;
  }
}
