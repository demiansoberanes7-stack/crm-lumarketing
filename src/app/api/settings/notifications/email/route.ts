import { parseBody, withAdmin } from "@/lib/api";
import { notificationEmailSchema } from "@/lib/notifications/email";
import { emailOverview, saveEmailConfig, sendTestEmail } from "@/server/notifications/email";
import { answer, withNotifications } from "@/server/notifications/http";

export const dynamic = "force-dynamic";

export const GET = withNotifications(withAdmin(async (session) => answer(() => emailOverview(session.organizationId))));

export const PUT = withNotifications(withAdmin(async (session, req: Request) => {
  const body = await parseBody(req, notificationEmailSchema);
  if (!body.ok) return body.response;
  return answer(() => saveEmailConfig(session.organizationId, body.data));
}));

/** Envía una prueba a los correos guardados. */
export const POST = withNotifications(withAdmin(async (session) => answer(() => sendTestEmail(session.organizationId))));
