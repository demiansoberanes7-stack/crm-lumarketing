import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";

type RequestSample = {
  at: number;
  route: string;
  status: number;
  durationMs: number;
  tenantKey: string | null;
  userKey: string | null;
};

type RingState = {
  samples: Array<RequestSample | undefined>;
  next: number;
  size: number;
};

const CAPACITY = 5_000;
const configuredRate = Number(process.env.PERF_SAMPLE_RATE);
const SAMPLE_RATE = process.env.PERF_SAMPLE_RATE?.trim() && configuredRate > 0 && configuredRate <= 1 ? configuredRate : 1;
const state = globalThis as typeof globalThis & { __crmApiPerformanceRing?: RingState };

function ring(): RingState {
  if (!state.__crmApiPerformanceRing) {
    state.__crmApiPerformanceRing = { samples: new Array(CAPACITY), next: 0, size: 0 };
  }
  return state.__crmApiPerformanceRing;
}

export function requestFingerprint(value: string | undefined): string | null {
  if (!value) return null;
  return createHash("sha256").update(value).digest("hex").slice(0, 12);
}

function safeRoute(operation: string): string {
  const match = /^([A-Z]+)\s+(\/[^\s]*)$/i.exec(operation);
  if (!match) return "UNKNOWN";
  const route = match[2]!
    .split("/")
    .map((part) => {
      if (!part) return part;
      if (
        part.length > 32 ||
        /^\d+$/.test(part) ||
        /^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(part) ||
        /^[a-z][a-z0-9-]*_[a-z0-9_-]{8,}$/i.test(part)
      ) return ":id";
      return part;
    })
    .join("/");
  return `${match[1]!.toUpperCase()} ${route}`;
}

export function recordApiRequest(input: {
  operation: string;
  durationMs: number;
  status: number;
  organizationId?: string;
  userId?: string;
}): void {
  // Los errores siempre se anotan; `PERF_SAMPLE_RATE` solo adelgaza lo normal.
  if (input.status < 500 && SAMPLE_RATE < 1 && Math.random() >= SAMPLE_RATE) return;
  const target = ring();
  target.samples[target.next] = {
    at: Date.now(),
    route: safeRoute(input.operation),
    status: input.status,
    durationMs: Math.max(0, Number(input.durationMs.toFixed(2))),
    tenantKey: requestFingerprint(input.organizationId),
    userKey: requestFingerprint(input.userId),
  };
  target.next = (target.next + 1) % CAPACITY;
  target.size = Math.min(target.size + 1, CAPACITY);
}

function percentile(values: number[], fraction: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)] ?? null;
}

export function getRequestPerformanceSnapshot(windowMs = 15 * 60_000) {
  const now = Date.now();
  const source = ring();
  const samples: RequestSample[] = [];
  for (let index = 0; index < source.size; index += 1) {
    const sample = source.samples[(source.next - 1 - index + CAPACITY) % CAPACITY];
    if (sample && now - sample.at <= windowMs) samples.push(sample);
  }

  const byRoute = new Map<string, RequestSample[]>();
  const byUser = new Map<string, RequestSample[]>();
  const byTenant = new Map<string, RequestSample[]>();
  for (const sample of samples) {
    const routeSamples = byRoute.get(sample.route) ?? [];
    routeSamples.push(sample);
    byRoute.set(sample.route, routeSamples);
    if (sample.userKey) {
      const userSamples = byUser.get(sample.userKey) ?? [];
      userSamples.push(sample);
      byUser.set(sample.userKey, userSamples);
    }
    if (sample.tenantKey) {
      const tenantSamples = byTenant.get(sample.tenantKey) ?? [];
      tenantSamples.push(sample);
      byTenant.set(sample.tenantKey, tenantSamples);
    }
  }
  const aggregate = (rows: RequestSample[]) => {
    const durations = rows.map((row) => row.durationMs);
    const errors = rows.filter((row) => row.status >= 500).length;
    const clientErrors = rows.filter((row) => row.status >= 400 && row.status < 500).length;
    return {
      requests: rows.length,
      errors,
      clientErrors,
      errorRate: rows.length ? Number((errors / rows.length).toFixed(4)) : 0,
      p50Ms: percentile(durations, 0.5),
      p90Ms: percentile(durations, 0.9),
      p95Ms: percentile(durations, 0.95),
      p99Ms: percentile(durations, 0.99),
      averageMs: durations.length ? Number((durations.reduce((sum, value) => sum + value, 0) / durations.length).toFixed(2)) : null,
      maxMs: durations.length ? Math.max(...durations) : null,
    };
  };
  const totals = aggregate(samples);
  const memory = process.memoryUsage();
  // Lo que de verdad cubren las muestras: recién arrancado, menos que la ventana.
  const coveredMs = Math.min(windowMs, process.uptime() * 1000, samples.length === CAPACITY ? now - samples.at(-1)!.at : windowMs);
  return {
    sampleRate: SAMPLE_RATE,
    requestsPerMinute: Number((samples.length / SAMPLE_RATE / Math.max(coveredMs / 60_000, 1)).toFixed(1)),
    generatedAt: new Date(now).toISOString(),
    windowMs,
    sampleCapacity: CAPACITY,
    sampleCount: samples.length,
    summary: totals,
    process: {
      uptimeSeconds: Math.round(process.uptime()),
      rssBytes: memory.rss,
      heapUsedBytes: memory.heapUsed,
      heapTotalBytes: memory.heapTotal,
      externalBytes: memory.external,
      arrayBuffersBytes: memory.arrayBuffers,
      eventLoopUtilization: Number(performance.eventLoopUtilization().utilization.toFixed(4)),
    },
    routes: [...byRoute.entries()]
      .map(([route, rows]) => ({ route, ...aggregate(rows) }))
      .sort((left, right) => (right.p95Ms ?? 0) - (left.p95Ms ?? 0))
      .slice(0, 50),
    users: [...byUser.entries()]
      .map(([userKey, rows]) => ({ userKey, ...aggregate(rows) }))
      .sort((left, right) => right.requests - left.requests)
      .slice(0, 50),
    tenants: [...byTenant.entries()]
      .map(([tenantKey, rows]) => ({ tenantKey, ...aggregate(rows) }))
      .sort((left, right) => right.requests - left.requests)
      .slice(0, 50),
    slowestRequests: samples
      .slice()
      .sort((left, right) => right.durationMs - left.durationMs)
      .slice(0, 20)
      .map(({ at, ...sample }) => ({ at: new Date(at).toISOString(), ...sample })),
    scope: "Este proceso Node únicamente; no representa réplicas distintas ni métricas físicas del host.",
  };
}
