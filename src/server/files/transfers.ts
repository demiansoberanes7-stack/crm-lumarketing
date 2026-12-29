import { sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";

export type TransferKind = "original" | "vista" | "miniatura" | "error";

/**
 * Cuenta de archivos entregados. Se suma en memoria y se guarda cada minuto:
 * una escritura por descarga sería otra fuente de latencia. Un reinicio pierde,
 * como mucho, el último minuto.
 */
const FLUSH_MS = 60_000;
type Count = { requests: number; bytes: number };
const state = globalThis as typeof globalThis & {
  __fileTransfers?: Map<string, Count>;
  __fileTransfersTimer?: ReturnType<typeof setTimeout>;
};

export function countTransfer(organizationId: string, kind: TransferKind, bytes: number, now = new Date()): void {
  const pending = (state.__fileTransfers ??= new Map());
  const key = JSON.stringify([organizationId, now.toISOString().slice(0, 10), kind]);
  const count = pending.get(key) ?? { requests: 0, bytes: 0 };
  count.requests += 1;
  count.bytes += bytes;
  pending.set(key, count);
  if (state.__fileTransfersTimer) return;
  state.__fileTransfersTimer = setTimeout(() => void flushTransfers().catch(() => undefined), FLUSH_MS);
  state.__fileTransfersTimer.unref?.();
}

export async function flushTransfers(): Promise<void> {
  if (state.__fileTransfersTimer) clearTimeout(state.__fileTransfersTimer);
  state.__fileTransfersTimer = undefined;
  const pending = state.__fileTransfers;
  if (!pending?.size) return;
  state.__fileTransfers = new Map();
  const T = schema.fileTransferDaily;
  for (const [key, count] of pending) {
    const [organizationId, day, kind] = JSON.parse(key) as [string, string, TransferKind];
    // Un negocio recién borrado no debe impedir que se guarden los demás.
    await getDb().insert(T).values({ organizationId, day, kind, ...count })
      .onConflictDoUpdate({ target: [T.organizationId, T.day, T.kind], set: { requests: sql`${T.requests} + ${count.requests}`, bytes: sql`${T.bytes} + ${count.bytes}` } })
      .catch(() => undefined);
  }
}
