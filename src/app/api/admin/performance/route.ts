import { performance } from "node:perf_hooks";
import { sql } from "drizzle-orm";
import { apiError, intParam, withOwner } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { isInstanceOwner } from "@/server/auth/on-signup";
import { getRequestPerformanceSnapshot, requestFingerprint } from "@/server/performance/request-metrics";

export const dynamic = "force-dynamic";

/** Operational data crosses tenants and is exclusively visible to the instance developer. */
export const GET = withOwner(async (session, req: Request) => {
  if (!(await isInstanceOwner(session.userId))) {
    return apiError(403, "not_instance_owner", "Solo quien opera esta instancia puede ver el panel.");
  }
  const minutes = intParam(new URL(req.url), "minutes", { fallback: 15, min: 1, max: 60 });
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
    tenants: snapshot.tenants.map((tenant) => ({
      ...tenant,
      organizationName: organizationsByKey.get(tenant.tenantKey) ?? "Instancia sin nombre",
    })),
  }, {
    headers: { "cache-control": "no-store" },
  });
});
