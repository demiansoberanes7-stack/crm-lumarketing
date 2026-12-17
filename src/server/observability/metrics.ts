import { monitorEventLoopDelay } from "node:perf_hooks";
import diagnosticsChannel from "node:diagnostics_channel";

const HISTOGRAM_BOUNDS_MS = [0.1, 0.25, 0.5, 1, 2, 5, 10, 25, 50, 100, 250, 500, 1_000, 2_500, 5_000, 10_000] as const;
const MAX_SERIES = 512;

export type WorkerName =
  | "agent_turn"
  | "inbound_webhook"
  | "automation"
  | "business_outbox"
  | "broadcast"
  | "google_business"
  | "meta_ads"
  | "comments"
  | "mercado_libre"
  | "email"
  | "agenda"
  | "cleanup_backup"
  | "mcp_maintenance";
export type ExternalProvider = "llm" | "meta_graph" | "outbound_webhook" | "media";
export type ExternalOutcome = "success" | "rate_limited" | "client_error" | "server_error" | "timeout" | "error";

type Histogram = {
  count: number;
  sum: number;
  max: number;
  buckets: number[];
};

type WorkerState = {
  pollMs: number;
  startedAt: number;
  startupFailed: boolean;
  disabled: boolean;
  lastCycleStartedAt: number | null;
  lastCycleAt: number | null;
  lastSuccessAt: number | null;
  lastErrorAt: number | null;
  inFlight: number;
  cycles: number;
  failures: number;
  processed: number;
  retried: number;
  failedJobs: number;
};

type MetricsState = {
  histograms: Map<string, { name: string; labels: Record<string, string>; histogram: Histogram }>;
  counters: Map<string, number>;
  requestBuckets: Array<{ second: number; count: number }>;
  workers: Map<WorkerName, WorkerState>;
  droppedSeries: number;
  eventLoop: ReturnType<typeof monitorEventLoopDelay> | null;
  cpuAt: number;
  cpuUsage: NodeJS.CpuUsage;
  databaseTracingStarted: boolean;
};

const globalState = globalThis as typeof globalThis & { __eng01Metrics?: MetricsState };
const state: MetricsState = globalState.__eng01Metrics ??= {
  histograms: new Map(),
  counters: new Map(),
  requestBuckets: Array.from({ length: 60 }, () => ({ second: -1, count: 0 })),
  workers: new Map(),
  droppedSeries: 0,
  eventLoop: null,
  cpuAt: performance.now(),
  cpuUsage: process.cpuUsage(),
  databaseTracingStarted: false,
};

/** Start one process-local event-loop monitor; repeated instrumentation calls are idempotent. */
export function startRuntimeMonitoring(): void {
  if (!state.eventLoop) {
    const monitor = monitorEventLoopDelay({ resolution: 20 });
    monitor.enable();
    state.eventLoop = monitor;
    state.cpuAt = performance.now();
    state.cpuUsage = process.cpuUsage();
  }
  if (!state.databaseTracingStarted) {
    state.databaseTracingStarted = true;
    diagnosticsChannel.subscribe("tracing:postgres:query:asyncEnd", recordPostgresQueryTrace);
    diagnosticsChannel.subscribe("postgres:pool", recordPostgresPoolEvent);
  }
}

function databaseCommandLabel(command: unknown): string {
  if (typeof command !== "string") return "OTHER";
  const normalized = command.trim().toUpperCase().split(/\s+/, 1)[0];
  return normalized && ["SELECT", "INSERT", "UPDATE", "DELETE", "MERGE", "COPY", "CALL"].includes(normalized)
    ? normalized
    : "OTHER";
}

function recordPostgresQueryTrace(value: unknown): void {
  if (!value || typeof value !== "object") return;
  const trace = value as {
    queued?: unknown;
    sent?: unknown;
    firstByte?: unknown;
    complete?: unknown;
    command?: unknown;
    error?: unknown;
  };
  const command = databaseCommandLabel(trace.command);
  const queued = typeof trace.queued === "number" ? trace.queued : null;
  const sent = typeof trace.sent === "number" ? trace.sent : null;
  const firstByte = typeof trace.firstByte === "number" ? trace.firstByte : null;
  const complete = typeof trace.complete === "number" ? trace.complete : null;
  if (queued !== null && sent !== null) {
    addHistogram("db_pool_wait_ms", { command }, Math.max(0, sent - queued));
  }
  const outcome = trace.error ? "error" : "success";
  if (sent !== null && complete !== null) {
    addHistogram("db_query_round_trip_ms", { command, outcome }, Math.max(0, complete - sent));
  }
  if (sent !== null && firstByte !== null) {
    addHistogram("db_first_byte_ms", { command, outcome }, Math.max(0, firstByte - sent));
  }
  if (firstByte !== null && complete !== null) {
    addHistogram("db_result_transfer_ms", { command, outcome }, Math.max(0, complete - firstByte));
  }
}

function recordPostgresPoolEvent(value: unknown): void {
  if (!value || typeof value !== "object") return;
  const event = value as { stats?: { waiting?: unknown } };
  const waiting = event.stats?.waiting;
  if (typeof waiting === "number" && Number.isFinite(waiting)) {
    state.counters.set("db_pool_waiting", Math.max(0, waiting));
  }
}

function addHistogram(name: string, labels: Record<string, string>, durationMs: number): void {
  if (!Number.isFinite(durationMs) || durationMs < 0) return;
  const safeLabels = Object.fromEntries(Object.entries(labels).sort(([a], [b]) => a.localeCompare(b)));
  const key = `${name}:${JSON.stringify(safeLabels)}`;
  let series = state.histograms.get(key);
  if (!series) {
    if (state.histograms.size >= MAX_SERIES) {
      state.droppedSeries++;
      return;
    }
    series = {
      name,
      labels: safeLabels,
      histogram: { count: 0, sum: 0, max: 0, buckets: Array(HISTOGRAM_BOUNDS_MS.length + 1).fill(0) },
    };
    state.histograms.set(key, series);
  }
  const hist = series.histogram;
  hist.count++;
  hist.sum += durationMs;
  hist.max = Math.max(hist.max, durationMs);
  const index = HISTOGRAM_BOUNDS_MS.findIndex((bound) => durationMs <= bound);
  hist.buckets[index < 0 ? hist.buckets.length - 1 : index]!++;
}

function quantile(histogram: Histogram, q: number): number | null {
  if (!histogram.count) return null;
  const target = Math.max(1, Math.ceil(histogram.count * q));
  let seen = 0;
  for (let i = 0; i < histogram.buckets.length; i++) {
    seen += histogram.buckets[i] ?? 0;
    if (seen >= target) return i < HISTOGRAM_BOUNDS_MS.length ? HISTOGRAM_BOUNDS_MS[i]! : histogram.max;
  }
  return histogram.max;
}

function routeGroup(rawUrl: string | null): string {
  if (!rawUrl) return "api:other";
  try {
    const parts = new URL(rawUrl, "http://localhost").pathname.split("/").filter(Boolean);
    if (parts[0] !== "api") return "app";
    const root = parts[1] ?? "other";
    if (root === "health") return "api:health";
    if (root === "contacts") return "api:contacts";
    if (root === "conversations" || root === "events") return "api:inbox";
    if (root === "pipeline" || root === "pipelines") return "api:pipeline";
    if (root === "catalog" || root === "branches") return "api:inventory";
    if (root === "dashboard" || root === "analytics") return "api:dashboard";
    if (root === "agent" || root === "bot" || root === "copilot") return "api:ai";
    if (root === "automation-flows" || root === "automations" || root === "broadcasts") return "api:automation";
    if (root === "connect" || root === "integrations" || root === "lumark-connect" || root === "webhooks" || root === "webchat") return "api:integrations";
    if (root === "media" || root === "expedientes") return "api:files";
    if (root === "settings" || root === "auth" || root === "oauth") return "api:configuration";
    return "api:other";
  } catch {
    return "api:other";
  }
}

function requestOf(args: unknown[]): Request | null {
  return args.find((arg) => Boolean(
    arg && typeof arg === "object" &&
    typeof (arg as { url?: unknown }).url === "string" &&
    typeof (arg as { method?: unknown }).method === "string"
  )) as Request | undefined ?? null;
}

function methodLabel(method: string | undefined): string {
  const normalized = method?.toUpperCase();
  return normalized && ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"].includes(normalized)
    ? normalized
    : "OTHER";
}

function statusLabel(status: number): string {
  if (!Number.isFinite(status) || status < 100) return "error";
  return `${Math.floor(status / 100)}xx`;
}

/**
 * Wraps an HTTP handler without exposing a raw path, request value, identity,
 * query string, or payload as a metric label.
 */
export function withHttpObservation<Args extends unknown[]>(
  handler: (...args: Args) => Promise<Response>
): (...args: Args) => Promise<Response> {
  return async (...args: Args) => {
    const request = requestOf(args);
    const startedAt = performance.now();
    let status = 500;
    try {
      const response = await handler(...args);
      status = response.status;
      return response;
    } finally {
      recordHttpObservation(
        request?.method,
        request?.url ?? null,
        status,
        performance.now() - startedAt
      );
    }
  };
}

export function recordHttpObservation(
  method: string | undefined,
  url: string | null,
  status: number,
  durationMs: number
): void {
  const route = routeGroup(url);
  const verb = methodLabel(method);
  const response = statusLabel(status);
  addHistogram("http_request_duration_ms", { route, method: verb, status: response }, durationMs);
  const second = Math.floor(Date.now() / 1_000);
  const bucket = state.requestBuckets[second % state.requestBuckets.length]!;
  if (bucket.second !== second) {
    bucket.second = second;
    bucket.count = 0;
  }
  bucket.count++;
  state.counters.set("http_requests_total", (state.counters.get("http_requests_total") ?? 0) + 1);
}

export function recordSseConnection(delta: 1 | -1): void {
  const current = state.counters.get("sse_active_connections") ?? 0;
  state.counters.set("sse_active_connections", Math.max(0, current + delta));
}

export function recordExternalCall(provider: ExternalProvider, outcome: ExternalOutcome, durationMs: number): void {
  addHistogram("external_call_duration_ms", { provider, outcome }, durationMs);
}

export async function observeExternalCall<T>(
  provider: ExternalProvider,
  operation: () => Promise<T>,
  statusOf?: (result: T) => number | null
): Promise<T> {
  const startedAt = performance.now();
  let outcome: ExternalOutcome = "error";
  try {
    const result = await operation();
    const status = statusOf?.(result) ?? null;
    outcome = status === null ? "success" : externalOutcome(status);
    return result;
  } catch (error) {
    outcome = error instanceof Error && /timeout|timed out|abort/i.test(error.name + " " + error.message)
      ? "timeout"
      : "error";
    throw error;
  } finally {
    recordExternalCall(provider, outcome, performance.now() - startedAt);
  }
}

function externalOutcome(status: number): ExternalOutcome {
  if (status >= 200 && status < 300) return "success";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "server_error";
  return "client_error";
}

export function recordDatabaseProbe(poolAcquireMs: number, queryRoundTripMs: number): void {
  addHistogram("db_pool_acquire_probe_ms", { probe: "reserved_connection" }, poolAcquireMs);
  addHistogram("db_probe_round_trip_ms", { query: "select_1" }, queryRoundTripMs);
}

export function registerWorker(name: WorkerName, pollMs: number): void {
  const existing = state.workers.get(name);
  if (existing) {
    existing.startupFailed = false;
    existing.disabled = false;
    existing.pollMs = pollMs;
    return;
  }
  state.workers.set(name, {
    pollMs,
    startedAt: Date.now(),
    startupFailed: false,
    disabled: false,
    lastCycleStartedAt: null,
    lastCycleAt: null,
    lastSuccessAt: null,
    lastErrorAt: null,
    inFlight: 0,
    cycles: 0,
    failures: 0,
    processed: 0,
    retried: 0,
    failedJobs: 0,
  });
}

export function setWorkerDisabled(name: WorkerName, pollMs: number): void {
  registerWorker(name, pollMs);
  const worker = state.workers.get(name);
  if (worker) worker.disabled = true;
}

export function enableWorker(name: WorkerName, pollMs: number): void {
  const worker = state.workers.get(name);
  if (worker) worker.disabled = false;
  else registerWorker(name, pollMs);
}

export function markWorkerStartupFailed(name: WorkerName, pollMs: number): void {
  registerWorker(name, pollMs);
  const worker = state.workers.get(name);
  if (!worker) return;
  worker.startupFailed = true;
  worker.lastErrorAt = Date.now();
}

export function beginWorkerCycle(name: WorkerName): number {
  const worker = state.workers.get(name);
  if (!worker) return performance.now();
  worker.inFlight++;
  worker.lastCycleStartedAt = Date.now();
  return performance.now();
}

export function finishWorkerCycle(
  name: WorkerName,
  startedAt: number,
  result: { ok: boolean; processed?: number; retried?: number; failed?: number }
): void {
  const durationMs = performance.now() - startedAt;
  addHistogram("worker_cycle_duration_ms", { worker: name, outcome: result.ok ? "success" : "error" }, durationMs);
  const worker = state.workers.get(name);
  if (!worker) return;
  worker.inFlight = Math.max(0, worker.inFlight - 1);
  worker.cycles++;
  worker.lastCycleAt = Date.now();
  if (result.ok) worker.lastSuccessAt = worker.lastCycleAt;
  else {
    worker.lastErrorAt = worker.lastCycleAt;
    worker.failures++;
  }
  worker.processed += result.processed ?? 0;
  worker.retried += result.retried ?? 0;
  worker.failedJobs += result.failed ?? 0;
}

export function recordJobTiming(
  name: WorkerName,
  queueMs: number,
  executionMs: number,
  outcome: "success" | "retry" | "failed" | "cancelled"
): void {
  addHistogram("job_queue_wait_ms", { queue: name }, queueMs);
  addHistogram("job_execution_duration_ms", { queue: name, outcome }, executionMs);
}

export function workerHealthSnapshot(now = Date.now()) {
  return [...state.workers.entries()].map(([name, worker]) => {
    const progressAt = worker.lastCycleAt ?? worker.startedAt;
    const staleAfterMs = Math.max(worker.pollMs * 3, 60_000);
    return {
      name,
      status: worker.disabled
        ? "disabled"
        : worker.startupFailed
        ? "startup_failed"
        : worker.inFlight > 0 && now - (worker.lastCycleStartedAt ?? now) > staleAfterMs
          ? "stalled"
        : worker.lastCycleAt === null
          ? now - worker.startedAt > staleAfterMs ? "stale" : "starting"
          : now - progressAt > staleAfterMs ? "stale" : "healthy",
      pollIntervalMs: worker.pollMs,
      startedAt: new Date(worker.startedAt).toISOString(),
      lastCycleStartedAt: worker.lastCycleStartedAt ? new Date(worker.lastCycleStartedAt).toISOString() : null,
      lastCycleAt: worker.lastCycleAt ? new Date(worker.lastCycleAt).toISOString() : null,
      lastSuccessAt: worker.lastSuccessAt ? new Date(worker.lastSuccessAt).toISOString() : null,
      lastErrorAt: worker.lastErrorAt ? new Date(worker.lastErrorAt).toISOString() : null,
      inFlight: worker.inFlight,
      cycles: worker.cycles,
      failures: worker.failures,
      processed: worker.processed,
      retried: worker.retried,
      failedJobs: worker.failedJobs,
      staleAfterMs,
    };
  });
}

export function runtimeMetricsSnapshot(now = Date.now()) {
  const second = Math.floor(now / 1_000);
  const requestsLast60s = state.requestBuckets
    .filter((bucket) => bucket.second >= second - 59 && bucket.second <= second)
    .reduce((total, bucket) => total + bucket.count, 0);
  const cpuNow = performance.now();
  const cpuElapsedMs = Math.max(0, cpuNow - state.cpuAt);
  const cpu = process.cpuUsage(state.cpuUsage);
  state.cpuAt = cpuNow;
  state.cpuUsage = process.cpuUsage();

  const loop = state.eventLoop;
  const eventLoopLagMs = loop ? {
    mean: Number.isFinite(loop.mean) ? loop.mean / 1e6 : null,
    p95: Number.isFinite(loop.percentile(95)) ? loop.percentile(95) / 1e6 : null,
    p99: Number.isFinite(loop.percentile(99)) ? loop.percentile(99) / 1e6 : null,
    max: Number.isFinite(loop.max) ? loop.max / 1e6 : null,
  } : null;
  loop?.reset();
  const memory = process.memoryUsage();

  return {
    generatedAt: new Date(now).toISOString(),
    process: {
      uptimeSeconds: Math.round(process.uptime()),
      cpuPercent: cpuElapsedMs > 0 ? ((cpu.user + cpu.system) / (cpuElapsedMs * 1_000)) * 100 : null,
      rssBytes: memory.rss,
      heapUsedBytes: memory.heapUsed,
      heapTotalBytes: memory.heapTotal,
      externalBytes: memory.external,
      arrayBuffersBytes: memory.arrayBuffers,
      eventLoopLagMs,
    },
    http: {
      requestsTotal: state.counters.get("http_requests_total") ?? 0,
      requestsLast60s,
      activeSseConnections: state.counters.get("sse_active_connections") ?? 0,
      droppedSeries: state.droppedSeries,
    },
    database: {
      poolWaiting: state.counters.get("db_pool_waiting") ?? 0,
    },
    histograms: [...state.histograms.values()].map(({ name, labels, histogram }) => ({
      name,
      labels,
      count: histogram.count,
      sumMs: round3(histogram.sum),
      meanMs: histogram.count ? round3(histogram.sum / histogram.count) : null,
      maxMs: round3(histogram.max),
      p50Ms: round3(quantile(histogram, 0.5)),
      p95Ms: round3(quantile(histogram, 0.95)),
      p99Ms: round3(quantile(histogram, 0.99)),
      buckets: histogram.buckets.map((count, index) => ({
        leMs: index < HISTOGRAM_BOUNDS_MS.length ? HISTOGRAM_BOUNDS_MS[index] : "+Inf",
        count,
      })),
    })),
    workers: workerHealthSnapshot(now),
  };
}

export function routeMetricGroup(pathname: string): string {
  return routeGroup(pathname);
}

/** @internal Reset process-local observations between unit tests. */
export function resetMetricsForTests(): void {
  state.histograms.clear();
  state.counters.clear();
  for (const bucket of state.requestBuckets) {
    bucket.second = -1;
    bucket.count = 0;
  }
  state.workers.clear();
  state.droppedSeries = 0;
}

function round3(value: number | null): number | null {
  return value === null ? null : Math.round(value * 1_000) / 1_000;
}
