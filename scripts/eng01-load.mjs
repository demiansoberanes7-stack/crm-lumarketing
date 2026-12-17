import { randomUUID } from "node:crypto";

const base = new URL(process.env.APP_BASE_URL ?? "http://127.0.0.1:3101");
const origin = new URL(process.env.ENG01_ORIGIN ?? base.origin);
const loopbackHosts = ["localhost", "127.0.0.1", "::1"];
if (!loopbackHosts.includes(base.hostname) || !loopbackHosts.includes(origin.hostname)) {
  throw new Error("ENG-01 solo permite ejecutar carga contra loopback; no se contactó ningún host remoto.");
}

const runId = randomUUID().slice(0, 10);
const email = process.env.ENG01_EMAIL ?? "eng01@example.test";
const password = process.env.ENG01_PASSWORD ?? "eng01-local-only-password";
const contactsCount = boundedInteger(process.env.ENG01_CONTACTS, 30, 0, 100);
const iterations = boundedInteger(process.env.ENG01_ITERATIONS, 20, 5, 100);
const concurrency = boundedInteger(process.env.ENG01_CONCURRENCY, 5, 1, 10);
const allContacts = process.env.ENG01_ALL_CONTACTS === "true";
let cookie = "";

function boundedInteger(value, fallback, min, max) {
  const parsed = Number(value);
  return Number.isInteger(parsed) ? Math.max(min, Math.min(max, parsed)) : fallback;
}

async function request(path, { method = "GET", body } = {}) {
  const response = await fetch(new URL(path, base), {
    method,
    headers: {
      origin: origin.origin,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...(cookie ? { cookie } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const cookies = response.headers.getSetCookie?.() ?? [];
  if (cookies.length) cookie = cookies.map((value) => value.split(";")[0]).join("; ");
  return response;
}

async function expectOk(path, options, { consumeBody = true } = {}) {
  const response = await request(path, options);
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`ENG-01 local scenario failed: route group request returned HTTP ${response.status}`);
  }
  if (consumeBody) await response.arrayBuffer();
  return response;
}

function percentile(sorted, q) {
  if (!sorted.length) return null;
  return Math.round(sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * q) - 1)] * 100) / 100;
}

function summary(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const total = sorted.reduce((sum, value) => sum + value, 0);
  return {
    samples: sorted.length,
    p50Ms: percentile(sorted, 0.5),
    p95Ms: percentile(sorted, 0.95),
    p99Ms: percentile(sorted, 0.99),
    maxMs: sorted.length ? Math.round(sorted[sorted.length - 1] * 100) / 100 : null,
    meanMs: sorted.length ? Math.round((total / sorted.length) * 100) / 100 : null,
  };
}

const DATABASE_HISTOGRAMS = new Set([
  "db_pool_wait_ms",
  "db_query_round_trip_ms",
  "db_first_byte_ms",
  "db_result_transfer_ms",
]);

function summarizeDatabaseDelta(before, after) {
  const keyOf = (series) => `${series.name}:${JSON.stringify(series.labels)}`;
  const oldSeries = new Map((before?.histograms ?? [])
    .filter((series) => DATABASE_HISTOGRAMS.has(series.name))
    .map((series) => [keyOf(series), series]));
  return (after?.histograms ?? [])
    .filter((series) => DATABASE_HISTOGRAMS.has(series.name))
    .map((series) => {
      const previous = oldSeries.get(keyOf(series));
      const buckets = series.buckets.map((bucket, index) => ({
        leMs: bucket.leMs,
        count: Math.max(0, bucket.count - (previous?.buckets[index]?.count ?? 0)),
      }));
      const count = buckets.reduce((total, bucket) => total + bucket.count, 0);
      const quantile = (q) => {
        if (!count) return null;
        const target = Math.max(1, Math.ceil(count * q));
        let observed = 0;
        for (const bucket of buckets) {
          observed += bucket.count;
          if (observed >= target) return bucket.leMs;
        }
        return null;
      };
      return {
        name: series.name,
        labels: series.labels,
        count,
        sumMs: Math.round(Math.max(0, series.sumMs - (previous?.sumMs ?? 0)) * 1000) / 1000,
        meanMs: count
          ? Math.round((Math.max(0, series.sumMs - (previous?.sumMs ?? 0)) / count) * 1000) / 1000
          : null,
        p50UpperBoundMs: quantile(0.5),
        p95UpperBoundMs: quantile(0.95),
        maxUpperBoundMs: [...buckets].reverse().find((bucket) => bucket.count > 0)?.leMs ?? null,
      };
    })
    .filter((series) => series.count > 0);
}

async function runConcurrent(jobs, limit) {
  let index = 0;
  const samples = new Map();
  const workers = Array.from({ length: Math.min(limit, jobs.length) }, async () => {
    while (index < jobs.length) {
      const job = jobs[index++];
      const startedAt = performance.now();
      await expectOk(job.path);
      const values = samples.get(job.group) ?? [];
      values.push(performance.now() - startedAt);
      samples.set(job.group, values);
    }
  });
  await Promise.all(workers);
  return samples;
}

console.log("ENG-01: verificando que el host es local y creando usuario/datos sintéticos.");
const signup = await request("/api/auth/sign-up/email", {
  method: "POST",
  body: { email, password, name: "ENG01 Synthetic Operator" },
});
if (!signup.ok) {
  cookie = "";
  const signin = await request("/api/auth/sign-in/email", {
    method: "POST",
    body: { email, password },
  });
  if (!signin.ok) throw new Error(`ENG-01 local setup failed: auth returned HTTP ${signin.status}`);
}
await expectOk("/api/auth/organization", {
  method: "POST",
  body: { name: "ENG-01 Synthetic" },
});
await expectOk("/api/contacts?limit=1");

for (let index = 0; index < contactsCount; index++) {
  await expectOk("/api/contacts", {
    method: "POST",
    body: { name: `ENG01 synthetic ${runId}-${index + 1}`, draft: true },
  });
}

const routeGroups = [
  { group: "health", path: "/api/health" },
  {
    group: "contacts",
    path: allContacts
      ? "/api/contacts?limit=100"
      : `/api/contacts?draft=true&q=${encodeURIComponent(`ENG01 synthetic ${runId}`)}&limit=100`,
  },
  { group: "pipeline", path: "/api/pipeline/board?pipeline=prospectos" },
  { group: "catalog", path: "/api/catalog?limit=50" },
  { group: "dashboard", path: "/api/dashboard?period=30d" },
  { group: "conversations", path: "/api/conversations?limit=50" },
];

for (const route of routeGroups) await expectOk(route.path);
const beforeRuntimeResponse = await expectOk("/api/settings/diagnostics/runtime", undefined, { consumeBody: false });
const beforeRuntime = await beforeRuntimeResponse.json();
const jobs = routeGroups.flatMap((route) => Array.from({ length: iterations }, () => route));
const startedAt = performance.now();
const samples = await runConcurrent(jobs, concurrency);
const elapsedMs = performance.now() - startedAt;
const runtimeResponse = await expectOk("/api/settings/diagnostics/runtime", undefined, { consumeBody: false });
const runtime = await runtimeResponse.json();

console.log(JSON.stringify({
  scenario: "synthetic-loopback-only",
  range: { contactsCreated: contactsCount, allContacts, iterationsPerRoute: iterations, concurrency },
  requestCount: jobs.length,
  elapsedMs: Math.round(elapsedMs * 100) / 100,
  throughputRequestsPerSecond: elapsedMs > 0 ? Math.round((jobs.length / (elapsedMs / 1_000)) * 100) / 100 : null,
  routes: Object.fromEntries([...samples.entries()].map(([group, values]) => [group, summary(values)])),
  runtime: {
    databaseStatus: runtime.database?.status ?? "unavailable",
    database: runtime.database ?? null,
    databaseMetrics: runtime.metrics?.database ?? null,
    databaseMetricsDuringLoad: summarizeDatabaseDelta(beforeRuntime.metrics, runtime.metrics),
    connections: runtime.database?.connections ?? null,
    process: runtime.metrics?.process ?? null,
    memory: runtime.memory ?? null,
    workers: (runtime.workers ?? []).map(({ name, status, pollIntervalMs, inFlight, cycles, failures, processed, retried, failedJobs }) => ({
      name,
      status,
      pollIntervalMs,
      inFlight,
      cycles,
      failures,
      processed,
      retried,
      failedJobs,
    })),
    queues: runtime.queues ?? null,
    disk: runtime.media ?? null,
  },
}, null, 2));
