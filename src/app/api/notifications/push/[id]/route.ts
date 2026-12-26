import { apiError, withAuth } from "@/lib/api";
import { withPush } from "@/server/notifications/push-http";
import { removeDevice } from "@/server/notifications/push";

export const DELETE = withPush(withAuth(async (session, _req: Request, { params }: { params: Promise<{ id: string }> }) =>
  (await removeDevice(session, { id: (await params).id })) ? Response.json({ ok: true }) : apiError(404, "not_found", "Ese dispositivo ya no está.")));
