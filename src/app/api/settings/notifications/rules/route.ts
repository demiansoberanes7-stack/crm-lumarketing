import { parseBody, withAdmin } from "@/lib/api";
import { ruleSchema } from "@/lib/notifications/catalog";
import { createRule, rulesOverview } from "@/server/notifications/admin";
import { answer, withNotifications } from "@/server/notifications/http";

export const dynamic = "force-dynamic";

export const GET = withNotifications(withAdmin(async (session) => answer(() => rulesOverview(session))));

export const POST = withNotifications(withAdmin(async (session, req: Request) => {
  const body = await parseBody(req, ruleSchema);
  if (!body.ok) return body.response;
  return answer(async () => ({ id: await createRule(session, body.data) }), 201);
}));
