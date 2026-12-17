import { publishPendingOutboxEvents } from "@/lib/events/business";

/**
 * Worker del outbox de eventos de negocio.
 *
 * Los productores confirman el evento en la MISMA transacción que la entidad;
 * este worker solo lo publica al bus in-process. No reintenta efectos externos:
 * `publishPendingOutboxEvents` ya persiste attempts/nextAttemptAt con backoff
 * acotado. El bus es local al proceso (como el resto de workers del monolito),
 * por lo que el Prompt 40 será el que fije versión y maneje la entrega durable
 * entre réplicas.
 */

const POLL_MS = 2_000;
const BATCH_SIZE = 50;

const state = globalThis as typeof globalThis & {
  __businessEventOutboxPoll?: ReturnType<typeof setInterval>;
  __businessEventOutboxTick?: boolean;
};

export async function publishBusinessEventOutboxOnce(): Promise<{
  published: number;
  failed: number;
}> {
  if (state.__businessEventOutboxTick) return { published: 0, failed: 0 };
  state.__businessEventOutboxTick = true;
  try {
    return await publishPendingOutboxEvents(BATCH_SIZE);
  } catch (error) {
    console.error("[business-events] falló el ciclo del outbox:", error);
    return { published: 0, failed: 0 };
  } finally {
    state.__businessEventOutboxTick = false;
  }
}

export function businessEventOutboxWorkerReady(): boolean {
  return Boolean(state.__businessEventOutboxPoll);
}

export async function startBusinessEventOutboxWorker(): Promise<void> {
  if (state.__businessEventOutboxPoll) return;
  // Un primer barrido inmediato recupera eventos pendientes de un reinicio,
  // igual que el worker de automatizaciones.
  await publishBusinessEventOutboxOnce();
  state.__businessEventOutboxPoll = setInterval(() => {
    void publishBusinessEventOutboxOnce();
  }, POLL_MS);
  state.__businessEventOutboxPoll.unref?.();
}
