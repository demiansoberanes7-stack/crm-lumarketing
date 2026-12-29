import { apiError } from "@/lib/api";
import { withManager } from "@/server/auth/advisor-scope";
import { distributeWaiting } from "@/server/distribution/assign";
import { getDistribution } from "@/server/distribution/settings";

export const dynamic = "force-dynamic";

/** Reparte los prospectos abiertos que siguen sin asesor. */
export const POST = withManager(async (session) => {
  const config = await getDistribution(session.organizationId);
  if (!config.enabled) return apiError(409, "off", "Enciende el reparto y guarda antes de repartir.");
  return Response.json(await distributeWaiting(session.organizationId, session.userId));
});
