import { withHttpObservation } from "@/server/observability/metrics";

export const dynamic = "force-dynamic";

/** Liveness: confirms the Node process can answer without touching PostgreSQL. */
export const GET = withHttpObservation(async (_req: Request) =>
  Response.json({ ok: true })
);
