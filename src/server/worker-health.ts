/**
 * Señal de vida de las tareas internas (los workers viven dentro del proceso).
 *
 * `/api/health` respondía «ok» aunque la Bandeja llevara horas sin procesar
 * mensajes: solo preguntaba por la base. Aquí cada tarea avisa al empezar una
 * vuelta (`beat`). Si se queda colgada, su candado de «ya estoy corriendo» no
 * se suelta, la siguiente vuelta no empieza y la señal envejece.
 */
const MINUTE = 60_000;

/** Tareas vigiladas: nombre visible y silencio máximo antes de darla por detenida. */
const WORKERS = {
  agente: { label: "Agente de IA", maxSilenceMs: 15 * MINUTE },
  voz: { label: "Notas de voz", maxSilenceMs: 10 * MINUTE },
  mensajes: { label: "Mensajes entrantes", maxSilenceMs: 10 * MINUTE },
  webhooks: { label: "Webhooks de salida", maxSilenceMs: 15 * MINUTE },
  automatizaciones: { label: "Automatizaciones", maxSilenceMs: 15 * MINUTE },
  campanas: { label: "Campañas", maxSilenceMs: 15 * MINUTE },
  "google-business": { label: "Google Business", maxSilenceMs: 60 * MINUTE },
  anuncios: { label: "Meta Ads", maxSilenceMs: 60 * MINUTE },
  "formularios-meta": { label: "Formularios de Meta", maxSilenceMs: 15 * MINUTE },
  "publicos-meta": { label: "Públicos de Meta", maxSilenceMs: 3 * 60 * MINUTE },
  reparto: { label: "Reparto de prospectos", maxSilenceMs: 15 * MINUTE },
  publicaciones: { label: "Publicaciones en redes", maxSilenceMs: 15 * MINUTE },
  comentarios: { label: "Comentarios", maxSilenceMs: 60 * MINUTE },
  "mercado-libre": { label: "Mercado Libre", maxSilenceMs: 60 * MINUTE },
  correo: { label: "Correo", maxSilenceMs: 60 * MINUTE },
  agenda: { label: "Agenda", maxSilenceMs: 60 * MINUTE },
  notificaciones: { label: "Notificaciones", maxSilenceMs: 15 * MINUTE },
  respaldos: { label: "Respaldos", maxSilenceMs: 60 * MINUTE },
} as const;

export type WorkerId = keyof typeof WORKERS;

const PULSE_MS = 30_000;
/** Un hueco así en el pulso no es una tarea colgada: el hosting durmió el proceso. */
const ASLEEP_MS = 2 * MINUTE;

type WorkerState = { startedAt: number; lastBeat: number; failed: boolean };
const state = globalThis as typeof globalThis & {
  __workerHealth?: Map<WorkerId, WorkerState>;
  __workerPulse?: ReturnType<typeof setInterval>;
  __workerPulseAt?: number;
  __workerAwakeSince?: number;
};
const registry = (state.__workerHealth ??= new Map<WorkerId, WorkerState>());

function notePulse(now: number): void {
  if (state.__workerPulseAt !== undefined && now - state.__workerPulseAt > ASLEEP_MS) {
    state.__workerAwakeSince = now;
  }
  state.__workerPulseAt = now;
}

export function workerStarted(id: WorkerId, now = Date.now()): void {
  registry.set(id, { startedAt: now, lastBeat: now, failed: false });
  if (state.__workerPulse) return;
  notePulse(now);
  state.__workerPulse = setInterval(() => notePulse(Date.now()), PULSE_MS);
  state.__workerPulse.unref?.();
}

export function workerFailed(id: WorkerId, now = Date.now()): void {
  registry.set(id, { startedAt: now, lastBeat: now, failed: true });
}

/** La tarea empezó una vuelta. Sin efecto si no se registró al arrancar (pruebas). */
export function beat(id: WorkerId, now = Date.now()): void {
  const worker = registry.get(id);
  if (worker) worker.lastBeat = now;
}

/** Nombres de las tareas que no arrancaron o dejaron de dar señales. Sin detalle del error: la ruta es pública. */
export function stoppedWorkers(now = Date.now()): string[] {
  notePulse(now);
  const awakeSince = state.__workerAwakeSince ?? 0;
  return [...registry]
    .filter(([id, worker]) =>
      worker.failed || now - Math.max(worker.lastBeat, awakeSince) > WORKERS[id].maxSilenceMs)
    .map(([id]) => WORKERS[id].label);
}

/** Última señal de cada tarea, para el panel de quien opera la instancia. */
export function workersSnapshot(now = Date.now()): { id: WorkerId; label: string; stopped: boolean; lastBeatAt: string }[] {
  const stopped = new Set(stoppedWorkers(now));
  return [...registry].map(([id, worker]) => ({
    id, label: WORKERS[id].label, stopped: stopped.has(WORKERS[id].label), lastBeatAt: new Date(worker.lastBeat).toISOString(),
  }));
}

/** Solo pruebas: olvida lo registrado y detiene el pulso. */
export function resetWorkerHealth(): void {
  registry.clear();
  if (state.__workerPulse) clearInterval(state.__workerPulse);
  state.__workerPulse = undefined;
  state.__workerPulseAt = undefined;
  state.__workerAwakeSince = undefined;
}
