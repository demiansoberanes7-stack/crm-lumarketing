import { parseBody, withAdmin } from "@/lib/api";
import { ruleSchema } from "@/lib/notifications/catalog";
import { previewRule } from "@/server/notifications/admin";
import { answer, withNotifications } from "@/server/notifications/http";

/** POST — explica la regla en palabras y a quién avisaría, sin guardarla. */
export const POST = withNotifications(withAdmin(async (session, req: Request) => {
  const body = await parseBody(req, ruleSchema);
  if (!body.ok) return body.response;
  return answer(() => previewRule(session, body.data));
}));
