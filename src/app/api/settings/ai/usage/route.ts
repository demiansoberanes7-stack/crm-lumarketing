import { withOwner } from "@/lib/api";
import { aiUsageSummary } from "@/server/ai/usage";
import { featureOn } from "@/server/features";

export const dynamic = "force-dynamic";

/** Consumo de IA de los últimos 30 días. */
export const GET = withOwner(async (session) =>
  featureOn("copiloto") ? Response.json(await aiUsageSummary(session.organizationId)) : new Response(null, { status: 404 }));
