import { z } from "zod";
import { parseBody, withAuth } from "@/lib/api";
import { withNotifications } from "@/server/notifications/http";
import { setDismissed, unreadCount } from "@/server/notifications/inbox";

const bodySchema = z.object({ ids: z.array(z.string().min(1).max(255)).min(1).max(200), dismissed: z.boolean().default(true) }).strict();

/** POST — quitar avisos de la lista propia, o devolverlos («Deshacer»). */
export const POST = withNotifications(withAuth(async (session, req: Request) => {
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  const updated = await setDismissed(session, body.data.ids, body.data.dismissed);
  return Response.json({ updated, unread: await unreadCount(session) });
}));
