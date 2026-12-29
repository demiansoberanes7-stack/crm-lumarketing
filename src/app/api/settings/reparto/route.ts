import { z } from "zod";
import { parseBody } from "@/lib/api";
import { advisorScore, canReceive, DEFAULT_ADVISOR, distributionSchema, EMPTY_METRICS, type Candidate } from "@/lib/lead-distribution";
import { withManager } from "@/server/auth/advisor-scope";
import { getBusinessSettings } from "@/server/business-settings";
import { countWaiting, recentAssignments } from "@/server/distribution/assign";
import { advisorMetrics } from "@/server/distribution/metrics";
import { getDistribution, saveDistribution } from "@/server/distribution/settings";
import { listProjectMembers } from "@/server/projects/members";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ config: distributionSchema, before: distributionSchema.shape.advisors });

async function overview(organizationId: string) {
  const [config, { timezone }, members] = await Promise.all([getDistribution(organizationId), getBusinessSettings(organizationId), listProjectMembers(organizationId)]);
  const [metrics, waiting, history] = await Promise.all([advisorMetrics(organizationId, config.schedule, timezone), countWaiting(organizationId), recentAssignments(organizationId)]);
  const people: Candidate[] = members.map(({ userId }) => ({ userId, rules: config.advisors[userId] ?? DEFAULT_ADVISOR, metrics: metrics.get(userId) ?? EMPTY_METRICS }));
  const group = people.filter(canReceive);
  return {
    config, waiting, history, timezone,
    members: members.map(({ userId, name, role }, index) => {
      const person = people[index]!;
      return { userId, name, role, metrics: person.metrics, score: canReceive(person) ? advisorScore(person, group, config.weights) : null };
    }),
  };
}

export const GET = withManager(async (session) => Response.json(await overview(session.organizationId)));

export const PUT = withManager(async (session, req: Request) => {
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  await saveDistribution(session.organizationId, body.data.config, body.data.before);
  return Response.json(await overview(session.organizationId));
});
