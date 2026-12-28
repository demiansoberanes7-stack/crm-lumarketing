import { beat } from "@/server/worker-health";

/**
 * Barrido in-process: manda lo que ya toca. Guardar una publicación lo despierta
 * al momento; el intervalo cubre lo programado y los reintentos.
 */
const POLL_MS = 20_000;
const SWEEP_MS = 6 * 60 * 60_000;

const state = globalThis as typeof globalThis & {
  __socialPoll?: ReturnType<typeof setInterval>;
  __socialRun?: Promise<void>;
  __socialAgain?: boolean;
  __socialSweptAt?: number;
};

export async function startSocialWorker(): Promise<void> {
  if (state.__socialPoll) return;
  state.__socialPoll = setInterval(() => void tick(), POLL_MS);
  state.__socialPoll.unref?.();
}

function tick(): Promise<void> {
  beat("publicaciones");
  if (state.__socialRun) {
    state.__socialAgain = true;
    return state.__socialRun;
  }
  state.__socialRun = run().finally(() => {
    state.__socialRun = undefined;
    if (state.__socialAgain) {
      state.__socialAgain = false;
      void tick();
    }
  });
  return state.__socialRun;
}

async function run(): Promise<void> {
  try {
    const { runDueSocialPosts } = await import("./publish");
    await runDueSocialPosts();
    if (Date.now() - (state.__socialSweptAt ?? 0) > SWEEP_MS) {
      state.__socialSweptAt = Date.now();
      const { removeOrphanPhotos } = await import("./media");
      await removeOrphanPhotos();
    }
  } catch (error) {
    console.error("[publicaciones] barrido fallido:", error instanceof Error ? error.message : error);
  }
}

/** Hay algo por mandar: no espera a la siguiente vuelta. */
export function kickSocialPosts(): void {
  void tick();
}
