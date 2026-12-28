import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { beat, stoppedWorkers } from "@/server/worker-health";
import type { EventType } from "@/lib/notifications/catalog";
import { ringAgain } from "@/server/reminders/alarm";
import { fireDueReminders } from "@/server/reminders/fire";
import { LANES, deliverOnce } from "./dispatcher";
import { processEventsOnce } from "./engine";
import { recordEvent } from "./events";
import { notificationsEnabled } from "./flag";
import { AI_HEAD_START_MS, scanEvent, scanOnce } from "./scans";

const POLL_MS = 10_000;
const KICK_MS = 50;
/** Da tiempo a que quien tiene abierto el chat lo marque como leído. */
const SOON_MS = 1_000;
const SCAN_EVERY_MS = 60_000;
const PRUNE_EVERY_MS = 6 * 3_600_000;
const PRUNE_BATCH = 2_000;
/** Días que se conserva cada tabla. */
const RETENTION = { app_event: 90, notification_delivery: 90, notification: 180 } as const;

type Lane = { running?: boolean; again?: boolean };
type State = {
  poll?: ReturnType<typeof setInterval>;
  kick?: ReturnType<typeof setTimeout>;
  lanes: Record<string, Lane>;
  soon: Map<string, ReturnType<typeof setTimeout>>;
  scannedAt?: number;
  prunedAt?: number;
};
const shared = globalThis as typeof globalThis & { __notifications?: State };
const worker: State = (shared.__notifications ??= { lanes: {}, soon: new Map() });

/** Una vuelta a la vez por tarea. Si llega trabajo a media vuelta, da otra al terminar. */
async function lane(name: string, run: () => Promise<unknown>): Promise<void> {
  const own = (worker.lanes[name] ??= {});
  if (own.running) { own.again = true; return; }
  own.running = true;
  try {
    do {
      own.again = false;
      await run();
    } while (own.again);
  } catch (error) {
    console.error(`[avisos] falló «${name}»:`, error instanceof Error ? error.message : error);
  } finally {
    own.running = false;
  }
}

async function prune(now: Date): Promise<void> {
  for (const [table, days] of Object.entries(RETENTION)) {
    const before = new Date(now.getTime() - days * 86_400_000).toISOString();
    const name = sql.identifier(table);
    // Por lotes: un borrado grande de una vez retendría la tabla.
    await getDb().execute(sql`delete from ${name} where id in (select id from ${name} where created_at < ${before}::timestamp limit ${PRUNE_BATCH})`);
  }
}

const deliver = (): void => { for (const name of LANES) void lane(name, () => deliverOnce(name)); };
const processEvents = () => lane("eventos", async () => {
  beat("notificaciones");
  // Se entrega tras cada evento: el primero de una ráfaga no espera al último.
  await processEventsOnce(new Date(), deliver);
});

async function scan(): Promise<void> {
  const now = new Date();
  const hour = now.toISOString().slice(0, 13);
  for (const label of stoppedWorkers()) {
    await recordEvent({ organizationId: "", type: "system.worker_stopped", subject: { type: "worker", id: label }, data: { worker: label }, actorUserId: null, dedupeKey: `worker:${label}:${hour}` });
  }
  if (await scanOnce(now) > 0) kickNotifications();
}

/** La revisión de cada minuto tarda varios segundos: va aparte para no detener los avisos del momento. */
function tick(): void {
  const now = Date.now();
  void lane("recordatorios", async () => {
    if (await fireDueReminders() > 0) kickNotifications();
    if (await ringAgain() > 0) deliver();
  });
  void processEvents();
  deliver();
  if (now - (worker.scannedAt ?? 0) >= SCAN_EVERY_MS) {
    worker.scannedAt = now;
    void lane("revisión", scan);
  }
  if (now - (worker.prunedAt ?? 0) >= PRUNE_EVERY_MS) {
    worker.prunedAt = now;
    void lane("limpieza", () => prune(new Date()));
  }
}

/** Atiende un evento recién registrado sin esperar la siguiente vuelta. */
export function kickNotifications(): void {
  if (!worker.poll || worker.kick) return;
  worker.kick = setTimeout(() => { worker.kick = undefined; void processEvents(); }, KICK_MS);
  worker.kick.unref?.();
}

/**
 * Revisa ya un evento que normalmente espera a la revisión de cada minuto. Se
 * juntan las ráfagas. Si el proceso muere antes, lo recoge esa revisión.
 */
export function scanSoon(organizationId: string, type: EventType): void {
  const key = `${organizationId}:${type}`;
  if (!worker.poll || worker.soon.has(key)) return;
  const timer = setTimeout(() => {
    worker.soon.delete(key);
    void scanEvent(organizationId, type)
      .then((created) => { if (created > 0) kickNotifications(); })
      .catch((error) => console.error(`[avisos] no se pudo revisar ${type}:`, error instanceof Error ? error.message : error));
  }, SOON_MS);
  timer.unref?.();
  worker.soon.set(key, timer);
}

/** Un cliente acaba de escribir: se avisa ya, o al agotar el turno de Markitos si le toca contestar. */
export function messageArrived(organizationId: string): void {
  scanSoon(organizationId, "conversation.message");
  // Una espera por mensaje: si se juntara con la de otro anterior, terminaría antes de tiempo.
  if (worker.poll) setTimeout(() => scanSoon(organizationId, "conversation.message"), AI_HEAD_START_MS).unref?.();
}

export async function startNotificationsWorker(): Promise<void> {
  if (!notificationsEnabled() || worker.poll) return;
  worker.poll = setInterval(tick, POLL_MS);
  worker.poll.unref?.();
  tick();
}
