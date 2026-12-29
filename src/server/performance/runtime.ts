import { monitorEventLoopDelay, performance, type IntervalHistogram } from "node:perf_hooks";

/**
 * Memoria, CPU y pausas del proceso, una muestra por minuto. Con una sola foto
 * no se distingue un pico de una fuga: aquí se guarda la última media jornada.
 */
const EVERY_MS = 60_000;
const KEEP = 12 * 60;
type Sample = { at: number; rss: number; heapUsed: number; external: number; cpu: number; loopP99Ms: number };
const state = globalThis as typeof globalThis & {
  __runtime?: { samples: Sample[]; delay: IntervalHistogram; cpu: NodeJS.CpuUsage; at: number; timer: ReturnType<typeof setInterval> };
};

export function startRuntimeMonitor(): void {
  if (state.__runtime) return;
  const delay = monitorEventLoopDelay({ resolution: 20 });
  delay.enable();
  const timer = setInterval(takeSample, EVERY_MS);
  timer.unref?.();
  state.__runtime = { samples: [], delay, cpu: process.cpuUsage(), at: performance.now(), timer };
}

function takeSample(): void {
  const run = state.__runtime!;
  const now = performance.now();
  const used = process.cpuUsage(run.cpu);
  const memory = process.memoryUsage();
  run.samples.push({
    at: Date.now(), rss: memory.rss, heapUsed: memory.heapUsed, external: memory.external,
    cpu: Number(((used.user + used.system) / 1000 / (now - run.at)).toFixed(4)),
    loopP99Ms: Number((run.delay.percentile(99) / 1e6).toFixed(1)),
  });
  if (run.samples.length > KEEP) run.samples.shift();
  run.cpu = process.cpuUsage();
  run.at = now;
  run.delay.reset();
}

/**
 * MB de heap que se ganan por hora, por mínimos cuadrados sobre los valles: el
 * recolector hace subir y bajar el heap, y lo que importa es si el piso sube.
 * `null` sin una hora de historia: antes de eso todo proceso crece.
 */
export function heapGrowthPerHour(samples: { at: number; heapUsed: number }[]): number | null {
  const floors: { at: number; heapUsed: number }[] = [];
  for (let at = 0; at + 10 <= samples.length; at += 10) floors.push(samples.slice(at, at + 10).reduce((low, sample) => sample.heapUsed < low.heapUsed ? sample : low));
  if (floors.length < 6) return null;
  const meanX = floors.reduce((sum, item) => sum + item.at, 0) / floors.length;
  const meanY = floors.reduce((sum, item) => sum + item.heapUsed, 0) / floors.length;
  const top = floors.reduce((sum, item) => sum + (item.at - meanX) * (item.heapUsed - meanY), 0);
  const bottom = floors.reduce((sum, item) => sum + (item.at - meanX) ** 2, 0);
  return bottom ? Number(((top / bottom) * 3_600_000 / 1024 / 1024).toFixed(2)) : null;
}

export function runtimeSnapshot() {
  const samples = state.__runtime?.samples ?? [];
  const last = samples.at(-1);
  return {
    cpu: last?.cpu ?? null,
    loopP99Ms: last?.loopP99Ms ?? null,
    peakRssBytes: samples.length ? Math.max(...samples.map((sample) => sample.rss)) : null,
    heapGrowthMbPerHour: heapGrowthPerHour(samples),
    minutes: samples.length,
  };
}

const threshold = (name: string, fallback: number): number => {
  const value = Number(process.env[name]);
  return process.env[name]?.trim() && Number.isFinite(value) && value > 0 ? value : fallback;
};

export type PerformanceAlert = { key: string; text: string; level: "warning" | "critical" };

/** Límites ajustables por variable de entorno; ver `.env.example`. */
export function performanceAlerts(input: { requests: number; p95Ms: number | null; errorRate: number; rssBytes: number }, runtime = runtimeSnapshot()): PerformanceAlert[] {
  const alerts: PerformanceAlert[] = [];
  const p95 = threshold("ALERT_P95_MS", 700);
  const errors = threshold("ALERT_5XX_PERCENT", 1);
  const rss = threshold("ALERT_RSS_MB", 900);
  const loop = threshold("ALERT_EVENT_LOOP_MS", 200);
  const growth = threshold("ALERT_HEAP_GROWTH_MB_HOUR", 25);
  // Con muy pocas peticiones, una sola lenta movería el p95.
  if (input.requests >= 20 && input.p95Ms !== null && input.p95Ms > p95) alerts.push({ key: "p95", level: "warning", text: `La API tarda ${Math.round(input.p95Ms)} ms en el p95 (límite: ${p95} ms).` });
  if (input.requests >= 20 && input.errorRate * 100 > errors) alerts.push({ key: "5xx", level: "critical", text: `${(input.errorRate * 100).toFixed(1)}% de respuestas 5xx (límite: ${errors}%).` });
  if (input.rssBytes > rss * 1024 * 1024) alerts.push({ key: "rss", level: "warning", text: `El proceso usa ${Math.round(input.rssBytes / 1024 / 1024)} MB de RAM (límite: ${rss} MB).` });
  if (runtime.loopP99Ms !== null && runtime.loopP99Ms > loop) alerts.push({ key: "loop", level: "warning", text: `El proceso se detuvo ${Math.round(runtime.loopP99Ms)} ms en el último minuto (límite: ${loop} ms).` });
  if (runtime.heapGrowthMbPerHour !== null && runtime.heapGrowthMbPerHour > growth) alerts.push({ key: "heap", level: "warning", text: `La memoria crece ${runtime.heapGrowthMbPerHour} MB por hora (límite: ${growth}). Puede ser una fuga.` });
  return alerts;
}
