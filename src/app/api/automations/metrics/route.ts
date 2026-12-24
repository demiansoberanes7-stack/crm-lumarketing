import { withManager } from "@/server/auth/advisor-scope";
import { getAutomationMetrics } from "@/server/automation-queue";

export const dynamic = "force-dynamic";

export const GET = withManager(async (session) => {
  const metrics = await getAutomationMetrics(session.organizationId);
  return Response.json({ metrics });
});
