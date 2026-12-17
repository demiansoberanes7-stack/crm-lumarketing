import { readFile, statfs } from "node:fs/promises";
import { sql } from "drizzle-orm";
import { DATABASE_POOL_MAX, getDb, getSql, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { recordDatabaseProbe, runtimeMetricsSnapshot, workerHealthSnapshot } from "./metrics";

type QueueAggregate = {
  pending: number;
  running: number;
  failed: number;
  retried: number;
  oldestPendingAt: Date | null;
};

function queueSummary(row: QueueAggregate | undefined) {
  const oldestPendingAgeMs = row?.oldestPendingAt
    ? Math.max(0, Date.now() - row.oldestPendingAt.getTime())
    : null;
  return {
    pending: Number(row?.pending ?? 0),
    running: Number(row?.running ?? 0),
    failed: Number(row?.failed ?? 0),
    retried: Number(row?.retried ?? 0),
    oldestPendingAgeMs,
  };
}

async function postgresSnapshot() {
  const client = getSql();
  const pool = () => ({
    connections: client.stats.connections,
    opening: client.stats.opening,
    idle: client.stats.idle,
    leased: client.stats.leased,
    waiting: client.stats.waiting,
  });
  const acquireStartedAt = performance.now();
  let connection: Awaited<ReturnType<typeof client.reserve>> | null = null;
  try {
    connection = await client.reserve();
    const poolAcquireMs = performance.now() - acquireStartedAt;
    const queryStartedAt = performance.now();
    const [activity] = await connection`
      SELECT
        count(*)::int AS total,
        count(*) FILTER (WHERE state = 'active')::int AS active,
        count(*) FILTER (WHERE state = 'idle')::int AS idle,
        count(*) FILTER (WHERE wait_event_type = 'Lock')::int AS lock_waiters,
        coalesce(max(extract(epoch FROM (clock_timestamp() - query_start)))
          FILTER (WHERE state = 'active' AND pid <> pg_backend_pid()), 0)::float8 AS max_active_query_seconds,
        (SELECT deadlocks::bigint FROM pg_stat_database WHERE datname = current_database()) AS deadlocks_total
      FROM pg_stat_activity
      WHERE datname = current_database() AND usename = current_user AND pid <> pg_backend_pid()
    `;
    const queryRoundTripMs = performance.now() - queryStartedAt;
    recordDatabaseProbe(poolAcquireMs, queryRoundTripMs);
    return {
      status: "ready" as const,
      configuredPoolMax: DATABASE_POOL_MAX,
      pool: pool(),
      poolAcquireProbeMs: round3(poolAcquireMs),
      probeRoundTripMs: round3(queryRoundTripMs),
      connections: {
        total: Number(activity?.total ?? 0),
        active: Number(activity?.active ?? 0),
        idle: Number(activity?.idle ?? 0),
        lockWaiters: Number(activity?.lock_waiters ?? 0),
        maxActiveQuerySeconds: round3(Number(activity?.max_active_query_seconds ?? 0)),
        deadlocksTotal: Number(activity?.deadlocks_total ?? 0),
      },
    };
  } catch {
    return {
      status: "unavailable" as const,
      configuredPoolMax: DATABASE_POOL_MAX,
      pool: pool(),
      poolAcquireProbeMs: null,
      probeRoundTripMs: null,
      connections: null,
    };
  } finally {
    connection?.release();
  }
}

async function queueSnapshot(organizationId: string) {
  const db = getDb();
  const inbound = await db.select({
      pending: sql<number>`count(*) FILTER (WHERE ${schema.inboundWebhookEvent.status} = 'pending')::int`,
      running: sql<number>`count(*) FILTER (WHERE ${schema.inboundWebhookEvent.lockedUntil} > now())::int`,
      failed: sql<number>`count(*) FILTER (WHERE ${schema.inboundWebhookEvent.status} = 'failed')::int`,
      retried: sql<number>`count(*) FILTER (WHERE ${schema.inboundWebhookEvent.attempts} > 1)::int`,
      oldestPendingAt: sql<Date | null>`min(${schema.inboundWebhookEvent.receivedAt}) FILTER (WHERE ${schema.inboundWebhookEvent.status} = 'pending')`,
    }).from(schema.inboundWebhookEvent).where(scoped(schema.inboundWebhookEvent.organizationId, organizationId));
  const agent = await db.select({
      pending: sql<number>`count(*) FILTER (WHERE ${schema.agentTurn.status} = 'queued')::int`,
      running: sql<number>`count(*) FILTER (WHERE ${schema.agentTurn.status} = 'running')::int`,
      failed: sql<number>`count(*) FILTER (WHERE ${schema.agentTurn.status} = 'failed')::int`,
      retried: sql<number>`count(*) FILTER (WHERE ${schema.agentTurn.attempts} > 1)::int`,
      oldestPendingAt: sql<Date | null>`min(${schema.agentTurn.runAt}) FILTER (WHERE ${schema.agentTurn.status} = 'queued')`,
    }).from(schema.agentTurn).where(scoped(schema.agentTurn.organizationId, organizationId));
  const automation = await db.select({
      pending: sql<number>`count(*) FILTER (WHERE ${schema.automationExecution.status} = 'queued')::int`,
      running: sql<number>`count(*) FILTER (WHERE ${schema.automationExecution.status} = 'running')::int`,
      failed: sql<number>`count(*) FILTER (WHERE ${schema.automationExecution.status} = 'failed')::int`,
      retried: sql<number>`count(*) FILTER (WHERE ${schema.automationExecution.attempts} > 1)::int`,
      oldestPendingAt: sql<Date | null>`min(${schema.automationExecution.scheduledAt}) FILTER (WHERE ${schema.automationExecution.status} = 'queued')`,
    }).from(schema.automationExecution).where(scoped(schema.automationExecution.organizationId, organizationId));
  const outbox = await db.select({
      pending: sql<number>`count(*) FILTER (WHERE ${schema.businessEventOutbox.status} = 'pending')::int`,
      running: sql<number>`count(*) FILTER (WHERE ${schema.businessEventOutbox.lockedUntil} > now())::int`,
      failed: sql<number>`count(*) FILTER (WHERE ${schema.businessEventOutbox.status} = 'failed')::int`,
      retried: sql<number>`count(*) FILTER (WHERE ${schema.businessEventOutbox.attempts} > 1)::int`,
      oldestPendingAt: sql<Date | null>`min(${schema.businessEventOutbox.createdAt}) FILTER (WHERE ${schema.businessEventOutbox.status} = 'pending')`,
    }).from(schema.businessEventOutbox).where(scoped(schema.businessEventOutbox.organizationId, organizationId));
  const broadcasts = await db.select({
      pending: sql<number>`count(*) FILTER (WHERE ${schema.broadcastRecipient.status} IN ('queued', 'waiting_window'))::int`,
      running: sql<number>`count(*) FILTER (WHERE ${schema.broadcastRecipient.status} = 'sending')::int`,
      failed: sql<number>`count(*) FILTER (WHERE ${schema.broadcastRecipient.status} = 'failed')::int`,
      retried: sql<number>`count(*) FILTER (WHERE ${schema.broadcastRecipient.attempts} > 1)::int`,
      oldestPendingAt: sql<Date | null>`min(${schema.broadcastRecipient.scheduledAt}) FILTER (WHERE ${schema.broadcastRecipient.status} IN ('queued', 'waiting_window'))`,
    }).from(schema.broadcastRecipient).where(scoped(schema.broadcastRecipient.organizationId, organizationId));
  const deadLetters = await db.select({ count: sql<number>`count(*)::int` })
      .from(schema.businessEventOutboxDeadLetter)
      .where(scoped(schema.businessEventOutboxDeadLetter.organizationId, organizationId));

  return {
    inboundWebhook: queueSummary(inbound[0]),
    agentTurn: queueSummary(agent[0]),
    automation: queueSummary(automation[0]),
    broadcasts: queueSummary(broadcasts[0]),
    businessEventOutbox: { ...queueSummary(outbox[0]), deadLetters: Number(deadLetters[0]?.count ?? 0) },
  };
}

async function processMemory() {
  const [memoryText, cgroupMemoryCurrent, cgroupMemoryMax, cgroupSwapCurrent, cgroupSwapMax] = await Promise.all([
    readFile("/proc/meminfo", "utf8").catch(() => ""),
    readNumberFile("/sys/fs/cgroup/memory.current"),
    readNumberFile("/sys/fs/cgroup/memory.max"),
    readNumberFile("/sys/fs/cgroup/memory.swap.current"),
    readNumberFile("/sys/fs/cgroup/memory.swap.max"),
  ]);
  const mem = new Map<string, number>();
  for (const line of memoryText.split("\n")) {
    const match = /^([A-Za-z_()]+):\s+(\d+)\s+kB$/.exec(line);
    if (match) mem.set(match[1]!, Number(match[2]) * 1024);
  }
  return {
    cgroupMemoryCurrentBytes: cgroupMemoryCurrent,
    cgroupMemoryLimitBytes: cgroupMemoryMax,
    cgroupSwapCurrentBytes: cgroupSwapCurrent,
    cgroupSwapLimitBytes: cgroupSwapMax,
    hostMemoryTotalBytes: mem.get("MemTotal") ?? null,
    hostMemoryAvailableBytes: mem.get("MemAvailable") ?? null,
    hostSwapTotalBytes: mem.get("SwapTotal") ?? null,
    hostSwapFreeBytes: mem.get("SwapFree") ?? null,
  };
}

async function readNumberFile(path: string): Promise<number | null> {
  const value = await readFile(path, "utf8").catch(() => null);
  if (!value) return null;
  const trimmed = value.trim();
  if (trimmed === "max") return null;
  const number = Number(trimmed);
  return Number.isFinite(number) ? number : null;
}

async function mediaStorageSnapshot() {
  const directory = process.env.MEDIA_DIR ?? "/data/media";
  const stats = await statfs(directory).catch(() => null);
  if (!stats) return { availableBytes: null, totalBytes: null };
  return {
    availableBytes: Number(stats.bavail) * Number(stats.bsize),
    totalBytes: Number(stats.blocks) * Number(stats.bsize),
  };
}

function round3(value: number): number {
  return Math.round(value * 1_000) / 1_000;
}

export async function runtimeSnapshot(organizationId: string) {
  const [database, queues, memory, media] = await Promise.all([
    postgresSnapshot(),
    queueSnapshot(organizationId),
    processMemory(),
    mediaStorageSnapshot(),
  ]);
  return {
    metrics: runtimeMetricsSnapshot(),
    database,
    queues,
    memory,
    media,
    workers: workerHealthSnapshot(),
    coverage: {
      scope: "current-process-and-organization",
      sqlDuration: "database probe only; business SQL duration is not separated from pool/network time",
      poolWait: "reserved-connection probe only; not a per-request pool-wait histogram",
    },
  };
}
