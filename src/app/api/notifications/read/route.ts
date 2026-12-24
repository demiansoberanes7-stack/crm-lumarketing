import { z } from "zod";
import { parseBody, withAuth } from "@/lib/api";
import { withNotifications } from "@/server/notifications/http";
import { markRead, unreadCount } from "@/server/notifications/inbox";

const bodySchema = z.object({
  ids: z.array(z.string().max(255)).max(200).optional(),
  all: z.boolean().optional(),
  read: z.boolean().default(true),
}).refine((value) => value.all ? value.read : Boolean(value.ids?.length), "Indica qué avisos");

/** POST — marcar como leídos o no leídos. */
export const POST = withNotifications(withAuth(async (session, req: Request) => {
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  const updated = await markRead(session, body.data);
  return Response.json({ updated, unread: await unreadCount(session) });
}));
