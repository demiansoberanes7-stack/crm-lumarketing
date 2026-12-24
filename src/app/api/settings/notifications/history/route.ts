import { intParam, withAdmin } from "@/lib/api";
import { DELIVERY_STATUS_LABELS } from "@/lib/notifications/catalog";
import { notificationHistory } from "@/server/notifications/admin";
import { answer, withNotifications } from "@/server/notifications/http";

export const dynamic = "force-dynamic";

export const GET = withNotifications(withAdmin(async (session, req: Request) => {
  const url = new URL(req.url);
  const status = url.searchParams.get("status") ?? "";
  return answer(() => notificationHistory(session, {
    status: Object.hasOwn(DELIVERY_STATUS_LABELS, status) ? status : undefined,
    limit: intParam(url, "limit", { fallback: 50, min: 1, max: 200 }),
  }));
}));
