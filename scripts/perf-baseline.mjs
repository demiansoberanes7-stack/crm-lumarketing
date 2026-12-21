#!/usr/bin/env node

const DEFAULT_PATHS = [
  "/api/health",
  "/advisor-web-template/index.html",
  "/advisor-web-template/properties.html",
];

function integerEnv(name, fallback, min, max) {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} debe ser un entero entre ${min} y ${max}`);
  }
  return value;
}

function percentile(values, fraction) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)];
}

function safePath(raw) {
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("?") || raw.includes("#")) {
    throw new Error(`PERF_PATHS solo acepta rutas absolutas sin query ni fragmento: ${raw}`);
  }
  const parsed = new URL(raw, "http://localhost");
  if (parsed.origin !== "http://localhost") throw new Error(`Ruta inválida: ${raw}`);
  return parsed.pathname;
}

function isLoopback(hostname) {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
}

async function request(url, timeoutMs) {
  const started = performance.now();
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    const headersAt = performance.now();
    const body = await response.arrayBuffer();
    const completedAt = performance.now();
    return {
      status: response.status,
      headersMs: Number((headersAt - started).toFixed(2)),
      totalMs: Number((completedAt - started).toFixed(2)),
      bytes: body.byteLength,
      headers: {
        cacheControl: response.headers.get("cache-control"),
        age: response.headers.get("age"),
        contentEncoding: response.headers.get("content-encoding"),
        serverTiming: response.headers.get("server-timing"),
        xCache: response.headers.get("x-cache"),
        cfCacheStatus: response.headers.get("cf-cache-status"),
      },
    };
  } catch (error) {
    return {
      status: null,
      headersMs: null,
      totalMs: Number((performance.now() - started).toFixed(2)),
      bytes: 0,
      error: error instanceof Error ? error.name : "UnknownError",
    };
  }
}

async function main() {
  const base = new URL(process.env.PERF_BASE_URL ?? "http://127.0.0.1:3101");
  if (!["http:", "https:"].includes(base.protocol) || base.username || base.password || base.search || base.hash) {
    throw new Error("PERF_BASE_URL debe ser HTTP(S), sin credenciales, query ni fragmento");
  }
  if (!isLoopback(base.hostname) && process.env.PERF_ALLOW_REMOTE !== "1") {
    throw new Error("Destino remoto bloqueado; establece PERF_ALLOW_REMOTE=1 para habilitarlo explícitamente");
  }

  const sampleCount = integerEnv("PERF_SAMPLES", 8, 3, 50);
  const timeoutMs = integerEnv("PERF_TIMEOUT_MS", 10_000, 500, 60_000);
  const paths = (process.env.PERF_PATHS ?? DEFAULT_PATHS.join(","))
    .split(",")
    .map((path) => safePath(path.trim()))
    .filter(Boolean);
  if (paths.length === 0 || paths.length > 20) throw new Error("PERF_PATHS debe contener entre 1 y 20 rutas");

  const results = [];
  for (const path of paths) {
    const url = new URL(path, base);
    await request(url, timeoutMs); // Una muestra de calentamiento, descartada.
    const samples = [];
    for (let i = 0; i < sampleCount; i += 1) samples.push(await request(url, timeoutMs));
    const completed = samples.filter((sample) => sample.status !== null);
    const totals = completed.map((sample) => sample.totalMs);
    results.push({
      path,
      samples: sampleCount,
      successful: samples.filter((sample) => sample.status !== null && sample.status < 400).length,
      failed: samples.filter((sample) => sample.status === null || sample.status >= 400).length,
      statusCodes: [...new Set(samples.map((sample) => sample.status).filter((status) => status !== null))],
      bytes: completed.at(-1)?.bytes ?? null,
      headersMs: {
        median: percentile(completed.map((sample) => sample.headersMs), 0.5),
        p95: percentile(completed.map((sample) => sample.headersMs), 0.95),
      },
      totalMs: {
        min: totals.length ? Math.min(...totals) : null,
        median: percentile(totals, 0.5),
        p95: percentile(totals, 0.95),
      },
      cacheHeaders: completed.at(-1)?.headers ?? null,
    });
  }

  process.stdout.write(`${JSON.stringify({
    generatedAt: new Date().toISOString(),
    baseUrl: base.origin,
    mode: isLoopback(base.hostname) ? "local" : "remote-low-volume",
    timeoutMs,
    results,
    note: "GET secuencial, sin auth ni cuerpos guardados; esto no es una prueba de carga.",
  }, null, 2)}\n`);
  if (results.some((result) => result.failed > 0)) process.exitCode = 1;
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 2;
});
