import { PROVIDERS, PROVIDER_IDS, type ProviderId, type ProviderState } from "@/lib/providers/catalog";

/**
 * Salud de cada proveedor, medida con el tráfico real (no gasta llamadas de
 * prueba). Vive en la memoria del proceso: el historial que debe sobrevivir a
 * un reinicio son los eventos `provider.down` y `provider.recovered`.
 */
export type Outcome =
  | "ok"
  /** Respondió, pero no aceptó la petición (4xx): el servicio está vivo. */
  | "rejected"
  | "auth"
  | "limit"
  | "temporary"
  | "timeout"
  | "network"
  | "permanent"
  | "incompatible";

/** Solo estos cuentan como caída: un 4xx es una respuesta, no una falla del servicio. */
const INFRASTRUCTURE = new Set<Outcome>(["temporary", "timeout", "network", "permanent"]);
export const FAILURES_TO_OPEN = 5;
export const OPEN_MS = 30_000;
/** Fallas más separadas que esto no son la misma caída. */
const STREAK_GAP_MS = 5 * 60_000;
const KEEP = 50;
/** A partir de aquí una respuesta correcta ya se siente lenta. */
const SLOW_MS = 10_000;

type Call = { at: number; ms: number; outcome: Outcome };
type Entry = {
  calls: Call[];
  total: number;
  failures: number;
  streak: number;
  lastFailureAt: number;
  lastOkAt: number;
  openUntil: number;
  probing: boolean;
  downSince: number;
};
const shared = globalThis as typeof globalThis & { __providerHealth?: Map<ProviderId, Entry> };
const registry = (shared.__providerHealth ??= new Map<ProviderId, Entry>());

function entry(id: ProviderId): Entry {
  let found = registry.get(id);
  if (!found) {
    found = { calls: [], total: 0, failures: 0, streak: 0, lastFailureAt: 0, lastOkAt: 0, openUntil: 0, probing: false, downSince: 0 };
    registry.set(id, found);
  }
  return found;
}

export function outcomeOf(status: number): Outcome {
  if (status < 400) return "ok";
  if (status === 401 || status === 403) return "auth";
  if (status === 429) return "limit";
  // Un servicio que dice «no implementado» no se arregla insistiendo. El 410 no entra: habla de un recurso.
  if (status === 501 || status === 505) return "permanent";
  if (status === 408 || status === 425 || status >= 500) return "temporary";
  return "rejected";
}

/** El dominio no existe o su certificado no es válido: esperar no lo compone. */
export function outcomeOfError(error: unknown): Outcome {
  if (!(error instanceof Error)) return "network";
  if (error.name === "TimeoutError" || error.name === "AbortError") return "timeout";
  const code = (error.cause as { code?: unknown } | undefined)?.code;
  return typeof code === "string" && /^(ENOTFOUND|CERT_|ERR_TLS|DEPTH_ZERO|SELF_SIGNED|UNABLE_TO_VERIFY)/.test(code) ? "permanent" : "network";
}

/** ¿Se puede leer ahora? Con el corte abierto solo pasa una petición de sondeo cada 30 segundos. */
export function mayRead(id: ProviderId, now = Date.now()): boolean {
  const state = registry.get(id);
  if (!state?.openUntil) return true;
  if (now < state.openUntil || state.probing) return false;
  state.probing = true;
  return true;
}

/** El corte está abierto: quien tenga una alternativa segura puede usarla sin esperar. */
export function isDown(id: ProviderId, now = Date.now()): boolean {
  return now < (registry.get(id)?.openUntil ?? 0);
}

export function noteOutcome(id: ProviderId, outcome: Outcome, ms: number, now = Date.now()): void {
  const state = entry(id);
  state.calls.push({ at: now, ms: Math.round(ms), outcome });
  if (state.calls.length > KEEP) state.calls.shift();
  state.total += 1;
  state.probing = false;
  if (!INFRASTRUCTURE.has(outcome)) {
    if (outcome === "ok") state.lastOkAt = now;
    else state.failures += 1;
    state.streak = 0;
    state.openUntil = 0;
    if (state.downSince) {
      const minutes = Math.max(1, Math.round((now - state.downSince) / 60_000));
      state.downSince = 0;
      announce("provider.recovered", id, now, { minutes });
    }
    return;
  }
  state.failures += 1;
  state.streak = now - state.lastFailureAt > STREAK_GAP_MS ? 1 : state.streak + 1;
  state.lastFailureAt = now;
  if (state.streak < FAILURES_TO_OPEN) return;
  state.openUntil = now + OPEN_MS;
  if (state.downSince) return;
  state.downSince = now;
  announce("provider.down", id, now, { reason: STATE_OF[outcome] ?? "error_temporal" });
}

/**
 * El código HTTP no siempre cuenta la verdad: Meta contesta 400 cuando el token
 * venció. Quien leyó el cuerpo corrige aquí la última medición.
 */
export function amendOutcome(id: ProviderId, outcome: Outcome): void {
  const last = registry.get(id)?.calls.at(-1);
  if (last) last.outcome = outcome;
}

/** El aviso nunca estorba a la llamada que lo provocó. */
function announce(type: "provider.down" | "provider.recovered", id: ProviderId, now: number, extra: Record<string, unknown>): void {
  if (process.env.NODE_ENV === "test") return;
  const slot = Math.floor(now / 600_000);
  void import("@/server/notifications/events")
    .then(({ recordEvent }) => recordEvent({
      organizationId: "", type, subject: { type: "provider", id }, data: { provider: PROVIDERS[id].label, ...extra },
      actorUserId: null, dedupeKey: `${type}:${id}:${slot}`,
    }))
    .catch(() => undefined);
}

const STATE_OF: Partial<Record<Outcome, ProviderState>> = {
  auth: "credenciales_invalidas",
  limit: "limite_alcanzado",
  temporary: "error_temporal",
  timeout: "error_temporal",
  network: "error_temporal",
  permanent: "error_permanente",
  incompatible: "incompatible",
};

function stateOf(entry: Entry): ProviderState {
  const last = entry.calls.at(-1);
  if (!last) return "sin_uso";
  // La caída termina cuando el servicio vuelve a contestar, no cuando pasan los 30 segundos.
  if (entry.downSince) return "desconectado";
  const failed = STATE_OF[last.outcome];
  if (failed) return failed;
  const recent = entry.calls.slice(-20);
  const broken = recent.filter((call) => INFRASTRUCTURE.has(call.outcome) || call.outcome === "limit").length;
  const slow = recent.filter((call) => call.ms >= SLOW_MS).length;
  return recent.length >= 5 && (broken / recent.length >= 0.2 || slow / recent.length >= 0.5) ? "degradado" : "disponible";
}

const percentile = (sorted: number[], p: number) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)]! : null;
const iso = (at: number) => (at ? new Date(at).toISOString() : null);

export type ProviderSnapshot = {
  id: ProviderId;
  state: ProviderState;
  total: number;
  failures: number;
  p50Ms: number | null;
  p95Ms: number | null;
  lastOkAt: string | null;
  lastFailureAt: string | null;
  downSince: string | null;
};

export function providerSnapshot(id: ProviderId): ProviderSnapshot {
  const state = registry.get(id);
  if (!state) return { id, state: "sin_uso", total: 0, failures: 0, p50Ms: null, p95Ms: null, lastOkAt: null, lastFailureAt: null, downSince: null };
  const times = state.calls.map((call) => call.ms).sort((a, b) => a - b);
  const lastFailure = state.calls.findLast((call) => call.outcome !== "ok" && call.outcome !== "rejected");
  return {
    id, state: stateOf(state), total: state.total, failures: state.failures,
    p50Ms: percentile(times, 0.5), p95Ms: percentile(times, 0.95),
    lastOkAt: iso(state.lastOkAt), lastFailureAt: iso(lastFailure?.at ?? 0), downSince: iso(state.downSince),
  };
}

export const providerSnapshots = (): ProviderSnapshot[] => PROVIDER_IDS.map(providerSnapshot);

/** Solo pruebas. */
export function resetProviderHealth(): void {
  registry.clear();
}
