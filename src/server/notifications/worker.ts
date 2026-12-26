import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { beat, stoppedWorkers } from "@/server/worker-health";
import { deliverOnce } from "./dispatcher";
import { processEventsOnce } from "./engine";
import { recordEvent } from "./events";
import { notificationsEnabled } from "./flag";
import { scanOnce } from "./scans";

const POLL_MS = 10_000;
const SCAN_EVERY_MS = 60_000;
const PRUNE_EVERY_MS = 6 * 3_600_000;
const PRUNE_BATCH = 2_000;
/** Días que se conserva cada tabla. */
const RETENTION = { app_event: 90, notification_delivery: 90, notification: 180 } as const;

const state = globalThis as typeof globalThis & {
  __notifications?: { poll?: ReturnType<typeof setInterval>; kick?: ReturnType<typeof setTimeout>; running?: boolean; again?: boolean; scannedAt?: number; prunedAt?: number };
};
const worker = (state.__notifications ??= {});

async function prune(now: Date): Promise<void> {
  for (const [table, days] of Object.entries(RETENTION)) {
    const before = new Date(now.getTime() - days * 86_400_000).toISOString();
    const name = sql.identifier(table);
    // Por lotes: un borrado grande de una vez retendría la tabla.
    await getDb().execute(sql`delete from ${name} where id in (select id from ${name} where created_at < ${before}::timestamp limit ${PRUNE_BATCH})`);
  }
}

async function tick(): Promise<void> {
  if (worker.running) { worker.again = true; return; }
  beat("notificaciones");
  worker.running = true;
  try {
    const now = new Date();
    if (now.getTime() - (worker.scannedAt ?? 0) >= SCAN_EVERY_MS) {
      worker.scannedAt = now.getTime();
      const hour = now.toISOString().slice(0, 13);
      for (const label of stoppedWorkers()) {
        await recordEvent({ organizationId: "", type: "system.worker_stopped", subject: { type: "worker", id: label }, data: { worker: label }, actorUserId: null, dedupeKey: `worker:${label}:${hour}` });
      }
      await scanOnce(now);
    }
    await processEventsOnce();
    await deliverOnce();
    if (now.getTime() - (worker.prunedAt ?? 0) >= PRUNE_EVERY_MS) {
      worker.prunedAt = now.getTime();
      await prune(now);
    }
  } catch (error) {
    console.error("[avisos] el ciclo falló:", error instanceof Error ? error.message : error);
  } finally {
    worker.running = false;
    if (worker.again) { worker.again = false; kickNotifications(); }
  }
}

/** Atiende un evento recién registrado sin esperar la siguiente vuelta. */
export function kickNotifications(): void {
  if (!worker.poll || worker.kick) return;
  worker.kick = setTimeout(() => { worker.kick = undefined; void tick(); }, 250);
  worker.kick.unref?.();
}

export async function startNotificationsWorker(): Promise<void> {
  if (!notificationsEnabled() || worker.poll) return;
  worker.poll = setInterval(() => void tick(), POLL_MS);
  worker.poll.unref?.();
  void tick();
}
