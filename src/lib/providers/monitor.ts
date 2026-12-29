import type { Contingency, ProviderState } from "./catalog";

/** Contrato entre `/api/admin/providers` y la pantalla «Servicios externos». */
export type IncidentState = "abierto" | "en_observacion" | "resuelto";
export type Severity = "critica" | "alta" | "media" | "baja" | "informativa";
export type Incident = {
  key: string;
  service: string;
  description: string;
  severity: Severity;
  impact: string;
  action: string;
  href: string | null;
  firstAt: string;
  lastAt: string;
  count: number;
  state: IncidentState;
};
export type ProviderRow = {
  id: string;
  label: string;
  category: string;
  state: ProviderState;
  total: number;
  failures: number;
  p50Ms: number | null;
  p95Ms: number | null;
  lastOkAt: string | null;
  lastFailureAt: string | null;
  impact: string;
  action: string;
  contingency: Contingency;
  alternatives: string;
  settings: string | null;
};
export type QueueRow = { id: string; label: string; waiting: number; late: number; failedToday: number; oldestLateAt: string | null };
export type WorkerRow = { id: string; label: string; stopped: boolean; lastBeatAt: string };
export type Monitor = {
  checkedAt: string;
  uptimeSeconds: number;
  memoryBytes: number;
  database: { ok: boolean; latencyMs: number | null };
  providers: ProviderRow[];
  queues: QueueRow[] | null;
  workers: WorkerRow[];
  /** Intentos de entrar que fallaron y siguen contando; `null` si no se pudo leer. */
  signIn: { attempts: number; blocked: number } | null;
  incidents: Incident[];
  /** `false`: una parte no se pudo leer, así que la lista puede estar corta. */
  incidentsComplete: boolean;
};

const HOUR = 3_600_000;

/**
 * Un aviso que se repite no tiene quien lo cierre: se considera abierto si pasó
 * en la última hora, en observación durante un día y resuelto si no volvió.
 */
export function incidentState(lastAt: number, now: number): IncidentState {
  if (now - lastAt < HOUR) return "abierto";
  return now - lastAt < 24 * HOUR ? "en_observacion" : "resuelto";
}

const RANK: Record<IncidentState, number> = { abierto: 0, en_observacion: 1, resuelto: 2 };
const WEIGHT: Record<Severity, number> = { critica: 0, alta: 1, media: 2, baja: 3, informativa: 4 };
/** Lo que pide atención primero: abiertos, luego por gravedad y por lo más nuevo. */
export const sortIncidents = (incidents: Incident[]): Incident[] =>
  [...incidents].sort((a, b) => RANK[a.state] - RANK[b.state] || WEIGHT[a.severity] - WEIGHT[b.severity] || b.lastAt.localeCompare(a.lastAt));
