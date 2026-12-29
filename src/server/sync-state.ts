import { sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { safeDiagnosticText } from "@/server/diagnostics/redact";

export type SyncProvider = "meta_ads" | "meta_ads_tree" | "meta_leads" | "google_leads" | "ga4" | "google_ads";
export type SyncOutcome = {
  error?: string | null;
  records?: number;
  from?: Date;
  to?: Date;
  currency?: string | null;
};

/**
 * Última lectura de cada plataforma, para decir de cuándo es un dato. Una falla
 * cambia el estado pero conserva `last_sync_at`: esa es la última vez que sí se
 * leyó. Nunca lanza: perder la marca no debe perder lo leído.
 */
export async function recordSync(organizationId: string, provider: SyncProvider, outcome: SyncOutcome = {}): Promise<void> {
  const S = schema.syncState;
  const now = new Date();
  const error = outcome.error ? safeDiagnosticText(outcome.error, 500) : null;
  const common = { lastStatus: error ? "error" : "ok", lastError: error, updatedAt: now, detail: { attemptedAt: now.toISOString() } };
  const success = { lastSyncAt: now, periodStart: outcome.from ?? null, periodEnd: outcome.to ?? null, recordsImported: outcome.records ?? 0, currency: outcome.currency ?? null };
  try {
    await getDb().insert(S)
      .values({ id: newId("syncState"), organizationId, provider, ...common, ...(error ? {} : success) })
      .onConflictDoUpdate({ target: [S.organizationId, S.provider], set: error ? common : { ...common, ...success } });
  } catch (failure) {
    console.warn(`[sync] no se pudo anotar ${provider}:`, failure instanceof Error ? failure.message : failure);
  }
}

/** ¿Hace más de `ms` que se leyó bien, o nunca? */
export async function syncIsOlderThan(organizationId: string, provider: SyncProvider, ms: number): Promise<boolean> {
  const rows = await getDb().execute(sql`select 1 from sync_state where organization_id = ${organizationId} and provider = ${provider} and last_sync_at > ${new Date(Date.now() - ms).toISOString()}::timestamp`);
  return rows.length === 0;
}
