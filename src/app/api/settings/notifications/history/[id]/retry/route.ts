import { withAdmin } from "@/lib/api";
import { retryFailed } from "@/server/notifications/admin";
import { answer, withNotifications } from "@/server/notifications/http";

type Params = { params: Promise<{ id: string }> };

export const POST = withNotifications(withAdmin(async (session, _req: Request, { params }: Params) => {
  const { id } = await params;
  return answer(() => retryFailed(session, id));
}));
