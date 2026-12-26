import { parseBody, withAuth } from "@/lib/api";
import { preferenceSchema } from "@/lib/notifications/catalog";
import { withNotifications } from "@/server/notifications/http";
import { pushPreferenceSchema } from "@/lib/notifications/push";
import { pushEnabled, pushPreferences } from "@/server/notifications/push";
import { getPreferences, savePreferences } from "@/server/notifications/inbox";

export const dynamic = "force-dynamic";

export const GET = withNotifications(withAuth(async (session) => Response.json({ preferences: await getPreferences(session), push: pushEnabled() ? await pushPreferences(session) : null })));

export const PUT = withNotifications(withAuth(async (session, req: Request) => {
  const body = await parseBody(req, preferenceSchema.extend({ push: pushPreferenceSchema.optional() }));
  if (!body.ok) return body.response;
  const { push, ...preferences } = body.data;
  await savePreferences(session, body.data);
  return Response.json({ preferences, push: push ?? null });
}));
