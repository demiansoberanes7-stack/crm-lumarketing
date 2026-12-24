import { parseBody, withAdmin } from "@/lib/api";
import { deleteGroup, saveGroup } from "@/server/notifications/admin";
import { answer, withNotifications } from "@/server/notifications/http";
import { groupSchema } from "../schema";

type Params = { params: Promise<{ id: string }> };

export const PUT = withNotifications(withAdmin(async (session, req: Request, { params }: Params) => {
  const { id } = await params;
  const body = await parseBody(req, groupSchema);
  if (!body.ok) return body.response;
  return answer(async () => ({ id: await saveGroup(session.organizationId, id, body.data) }));
}));

export const DELETE = withNotifications(withAdmin(async (session, _req: Request, { params }: Params) => {
  const { id } = await params;
  return answer(() => deleteGroup(session.organizationId, id));
}));
