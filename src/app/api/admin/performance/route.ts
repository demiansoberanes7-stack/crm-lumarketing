import { performance } from "node:perf_hooks";
import { sql } from "drizzle-orm";
import { apiError, intParam, withOwner } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { isInstanceOwner } from "@/server/auth/on-signup";
import { performanceAlerts, runtimeSnapshot } from "@/server/performance/runtime";
import { getRequestPerformanceSnapshot, requestFingerprint } from "@/server/performance/request-metrics";

export const dynamic = "force-dynamic";

/** `null`: la extensión no está o este usuario no la puede leer. */
async function slowestQueries(): Promise<{ query: string; calls: number; meanMs: number; totalMs: number }[] | null> {
  try {
    const [home] = await getDb().execute(sql`select n.nspname as name from pg_extension e join pg_namespace n on n.oid = e.extnamespace where e.extname = 'pg_stat_statements'`);
    if (!home) return null;
    const rows = await getDb().execute(sql`select left(regexp_replace(query, '\\s+', ' ', 'g'), 160) as query, calls::int as calls, round(mean_exec_time::numeric, 1)::float8 as "meanMs", round(total_exec_time::numeric)::float8 as "totalMs"
      from ${sql.identifier(String(home.name))}.pg_stat_statements where dbid = (select oid from pg_database where datname = current_database())
        and userid = (select oid from pg_roles where rolname = current_user) and calls >= 5 order by mean_exec_time desc limit 10`);
    return [...rows] as unknown as { query: string; calls: number; meanMs: number; totalMs: number }[];
  } catch {
    return null;
  }
}

/** Operational data crosses tenants and is exclusively visible to the instance developer. */
export const GET = withOwner(async (session, req: Request) => {
  if (!(await isInstanceOwner(session.userId))) {
    return apiError(403, "not_instance_owner", "Solo quien opera esta instancia puede ver el panel.");
  }
  const minutes = intParam(new URL(req.url), "minutes", { fallback: 15, min: 1, max: 60 });
  const runtime = runtimeSnapshot();
  const snapshot = getRequestPerformanceSnapshot(minutes * 60_000);
  const databaseCheck = {
    status: "unavailable" as "available" | "unavailable",
    latencyMs: null as number | null,
    checkedAt: new Date().toISOString(),
    failureCode: null as string | null,
  };
  try {
    const startedAt = performance.now();
    await getDb().execute(sql`SELECT 1`);
    databaseCheck.status = "available";
    databaseCheck.latencyMs = Number((performance.now() - startedAt).toFixed(2));
  } catch {
    databaseCheck.failureCode = "database_probe_failed";
  }

  let diagnostics: { available: boolean; unresolvedErrors: number | null } = {
    available: false,
    unresolvedErrors: null,
  };
  if (databaseCheck.status === "available") {
    try {
      const rows = await getDb().execute(sql`
        SELECT count(*)::int AS count
        FROM diagnostic_event
        WHERE created_at >= now() - (${minutes} * interval '1 minute')
          AND severity = 'error'
          AND resolved_at IS NULL
      `);
      diagnostics = { available: true, unresolvedErrors: Number(rows[0]?.count ?? 0) };
    } catch {
      // An unavailable diagnostic table is not reported as zero errors.
      diagnostics = { available: false, unresolvedErrors: null };
    }
  }

  // Cuántas conexiones ocupa el CRM y qué consultas pesan más. El texto de
  // pg_stat_statements no trae valores, solo la forma de la consulta.
  const [connections, slowQueries] = databaseCheck.status !== "available" ? [null, null] : await Promise.all([
    getDb().execute(sql`select state, count(*)::int as total from pg_stat_activity where datname = current_database() and usename = current_user group by 1`)
      .then((rows) => [...rows] as { state: string | null; total: number }[], () => null),
    slowestQueries(),
  ]);

  let organizationsByKey = new Map<string, string>();
  if (snapshot.tenants.length > 0) {
    try {
      const organizations = await getDb().select({ id: schema.organization.id, name: schema.organization.name }).from(schema.organization);
      organizationsByKey = new Map(organizations.map((organization) => [
        requestFingerprint(organization.id)!,
        organization.name,
      ]));
    } catch {
      // Live process metrics remain useful if the name lookup is unavailable.
    }
  }
  return Response.json({
    ...snapshot,
    database: databaseCheck,
    diagnostics,
    connections,
    slowQueries,
    runtime,
    alerts: performanceAlerts({ requests: snapshot.summary.requests, p95Ms: snapshot.summary.p95Ms, errorRate: snapshot.summary.errorRate, rssBytes: snapshot.process.rssBytes }, runtime),
    tenants: snapshot.tenants.map((tenant) => ({
      ...tenant,
      organizationName: organizationsByKey.get(tenant.tenantKey) ?? "Instancia sin nombre",
    })),
  }, {
    headers: { "cache-control": "no-store" },
  });
});
