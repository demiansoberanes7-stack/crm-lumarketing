import { z } from "zod";
import { parseBody, withAdmin } from "@/lib/api";
import { ruleSchema } from "@/lib/notifications/catalog";
import { deleteRule, setRuleActive, updateRule } from "@/server/notifications/admin";
import { answer, withNotifications } from "@/server/notifications/http";

type Params = { params: Promise<{ id: string }> };

export const PUT = withNotifications(withAdmin(async (session, req: Request, { params }: Params) => {
  const { id } = await params;
  const body = await parseBody(req, ruleSchema);
  if (!body.ok) return body.response;
  return answer(() => updateRule(session, id, body.data));
}));

/** PATCH — encender o apagar. */
export const PATCH = withNotifications(withAdmin(async (session, req: Request, { params }: Params) => {
  const { id } = await params;
  const body = await parseBody(req, z.object({ active: z.boolean() }));
  if (!body.ok) return body.response;
  return answer(() => setRuleActive(session, id, body.data.active));
}));

export const DELETE = withNotifications(withAdmin(async (session, _req: Request, { params }: Params) => {
  const { id } = await params;
  return answer(() => deleteRule(session, id));
}));
