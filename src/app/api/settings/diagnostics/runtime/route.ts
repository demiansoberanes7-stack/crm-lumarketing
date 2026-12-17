import { withOwner } from "@/lib/api";
import { runtimeSnapshot } from "@/server/observability/runtime";

export const dynamic = "force-dynamic";

/** Runtime diagnostics are aggregated, tenant-scoped and owner-only. */
export const GET = withOwner(async (session) =>
  Response.json(await runtimeSnapshot(session.organizationId), {
    headers: { "Cache-Control": "no-store" },
  })
);
