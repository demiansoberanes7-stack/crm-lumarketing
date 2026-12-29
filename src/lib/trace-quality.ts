/** Calidad de los datos: lo que comparten la pantalla y el servidor. */
export type QualityRecord = { id: string; title: string; detail: string; href: string | null };
export type QualityCheck = {
  id: string; title: string;
  /** La regla, en palabras: qué cuenta y qué no. */
  rule: string;
  source: string; severity: "danger" | "warning" | "info";
  count: number; total: number; records: QualityRecord[];
};
export type QualityPair = { a: { id: string; name: string; channel: string; phone: string | null }; b: { id: string; name: string; channel: string; phone: string | null }; signals: string[]; confidence: "alta" | "media" };
export type SyncLine = { id: string; name: string; status: "ok" | "error" | "atrasada" | "sin_conectar"; lastAt: string | null; records: number | null; error: string | null };
export type QualityResponse = { checks: QualityCheck[]; pairs: QualityPair[]; syncs: SyncLine[]; checkedAt: string };

export const SIGNAL_LABELS: Record<string, string> = { telefono: "Mismo teléfono", correo: "Mismo correo", formulario: "Mismo formulario" };

/** Los últimos diez dígitos: con lada, con 52, con 521 o con espacios es el mismo número. */
export const phoneKey = (phone: string | null | undefined): string | null => {
  const digits = (phone ?? "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : null;
};
/** Dos señales, o el teléfono solo, dan confianza alta. El nombre no es una señal. */
export const pairConfidence = (signals: string[]): "alta" | "media" => (signals.includes("telefono") || signals.length > 1 ? "alta" : "media");

const HOURS = 3_600_000;
/** Cada cuánto debe leerse cada plataforma antes de decir que está atrasada. */
export const SYNC_LIMITS: Record<string, { name: string; staleMs: number | null }> = {
  meta_ads: { name: "Meta Ads, inversión", staleMs: 3 * HOURS },
  meta_ads_tree: { name: "Meta Ads, campañas y anuncios", staleMs: 24 * HOURS },
  meta_leads: { name: "Formularios de Meta", staleMs: 3 * HOURS },
  // Llegan solos cuando alguien los llena, o se leen al abrir el Dashboard: no se atrasan.
  google_leads: { name: "Formularios de Google Ads", staleMs: null },
  ga4: { name: "Google Analytics", staleMs: null },
  google_ads: { name: "Google Ads, inversión", staleMs: null },
};
export function syncLine(id: string, row: { lastAt: number | null; status: string | null; error: string | null; records: number | null } | undefined, now = Date.now()): SyncLine {
  const { name, staleMs } = SYNC_LIMITS[id]!;
  if (!row) return { id, name, status: "sin_conectar", lastAt: null, records: null, error: null };
  const stale = staleMs !== null && row.lastAt !== null && now - row.lastAt > staleMs;
  return { id, name, status: row.status === "error" ? "error" : stale ? "atrasada" : "ok", lastAt: row.lastAt === null ? null : new Date(row.lastAt).toISOString(), records: row.records, error: row.error };
}
