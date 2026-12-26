import { parseBody, withAdmin } from "@/lib/api";
import { saveGroup } from "@/server/notifications/admin";
import { answer, withNotifications } from "@/server/notifications/http";
import { groupSchema } from "./schema";

export const POST = withNotifications(withAdmin(async (session, req: Request) => {
  const body = await parseBody(req, groupSchema);
  if (!body.ok) return body.response;
  return answer(async () => ({ id: await saveGroup(session.organizationId, null, body.data) }), 201);
}));
