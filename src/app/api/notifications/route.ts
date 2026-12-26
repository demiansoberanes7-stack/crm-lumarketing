import { intParam, withAuth } from "@/lib/api";
import { PRIORITIES, type Priority } from "@/lib/notifications/catalog";
import { withNotifications } from "@/server/notifications/http";
import { listNotifications, unreadCount } from "@/server/notifications/inbox";

export const dynamic = "force-dynamic";

/** GET — avisos de quien pregunta. `?count=1` devuelve solo el contador. */
export const GET = withNotifications(withAuth(async (session, req: Request) => {
  const url = new URL(req.url);
  if (url.searchParams.get("count")) return Response.json({ unread: await unreadCount(session) });
  const priority = url.searchParams.get("priority");
  const before = new Date(url.searchParams.get("before") ?? "");
  const [list, unread] = await Promise.all([
    listNotifications(session, {
      unread: url.searchParams.get("unread") === "1",
      module: url.searchParams.get("module") || undefined,
      priority: PRIORITIES.includes(priority as Priority) ? (priority as Priority) : undefined,
      q: url.searchParams.get("q")?.trim().slice(0, 100) || undefined,
      before: Number.isNaN(before.getTime()) ? undefined : before,
      limit: intParam(url, "limit", { fallback: 30, min: 1, max: 100 }),
    }),
    unreadCount(session),
  ]);
  return Response.json({ ...list, unread });
}));
