import { parseBody, withAuth } from "@/lib/api";
import { preferenceSchema } from "@/lib/notifications/catalog";
import { withNotifications } from "@/server/notifications/http";
import { getPreferences, savePreferences } from "@/server/notifications/inbox";

export const dynamic = "force-dynamic";

export const GET = withNotifications(withAuth(async (session) => Response.json({ preferences: await getPreferences(session) })));

export const PUT = withNotifications(withAuth(async (session, req: Request) => {
  const body = await parseBody(req, preferenceSchema);
  if (!body.ok) return body.response;
  await savePreferences(session, body.data);
  return Response.json({ preferences: body.data });
}));
