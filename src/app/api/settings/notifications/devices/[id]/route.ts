import { apiError, withAdmin } from "@/lib/api";
import { withPush } from "@/server/notifications/push-http";
import { revokeDevice } from "@/server/notifications/push";

export const DELETE = withPush(withAdmin(async (session, _req: Request, { params }: { params: Promise<{ id: string }> }) =>
  (await revokeDevice(session.organizationId, (await params).id)) ? Response.json({ ok: true }) : apiError(404, "not_found", "Ese dispositivo ya no está.")));
