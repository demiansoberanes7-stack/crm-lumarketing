import { getDb, schema } from "@/lib/db";
import { googleBusinessEnabled } from "@/server/google-business/flag";
import { syncOrganization } from "@/server/google-business/sync";
import { beginWorkerCycle, enableWorker, finishWorkerCycle, registerWorker, setWorkerDisabled } from "@/server/observability/metrics";

/**
 * Poller in-process de reseñas de Google Business (patrón automation-queue):
 * cada 5 minutos barre las organizaciones con credenciales y las sincroniza.
 * Singleton en globalThis — una instancia = un proceso. Su fallo jamás bloquea
 * nada: cada org se intenta por su cuenta y los errores van a diagnósticos.
 */

const POLL_MS = 5 * 60_000;

const workerState = globalThis as typeof globalThis & {
  __gbPoll?: ReturnType<typeof setInterval>;
  __gbTick?: boolean;
};

export function googleBusinessWorkerReady(): boolean {
  return Boolean(workerState.__gbPoll);
}

export async function startGoogleBusinessWorker(): Promise<void> {
  if (workerState.__gbPoll) return;
  registerWorker("google_business", POLL_MS);
  // Barrido inmediato diferido: el proceso todavía está compilando rutas.
  setTimeout(() => void runGoogleBusinessWorkerOnce(), 60_000).unref?.();
  workerState.__gbPoll = setInterval(() => {
    void runGoogleBusinessWorkerOnce();
  }, POLL_MS);
  workerState.__gbPoll.unref?.();
}

/** Un barrido de todas las orgs con credenciales. Exportado para tests. */
export async function runGoogleBusinessWorkerOnce(): Promise<void> {
  if (workerState.__gbTick) return;
  if (!googleBusinessEnabled()) {
    setWorkerDisabled("google_business", POLL_MS);
    return;
  }
  enableWorker("google_business", POLL_MS);
  workerState.__gbTick = true;
  const cycleStartedAt = beginWorkerCycle("google_business");
  let cycleOk = true;
  let processed = 0;
  let failed = 0;
  try {
    const rows = await getDb()
      .select({ organizationId: schema.googleBusinessCredentials.organizationId })
      .from(schema.googleBusinessCredentials);
    for (const row of rows) {
      try {
        await syncOrganization(row.organizationId);
        processed++;
      } catch (err) {
        failed++;
        console.error("[google-business] sync falló para", row.organizationId, err);
      }
    }
  } catch (err) {
    cycleOk = false;
    // La BD puede no estar lista al arrancar.
    console.error("[google-business] barrido falló:", err);
  } finally {
    workerState.__gbTick = false;
    finishWorkerCycle("google_business", cycleStartedAt, { ok: cycleOk, processed, failed });
  }
}
