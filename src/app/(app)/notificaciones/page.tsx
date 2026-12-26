import { notFound } from "next/navigation";
import { requireSession } from "@/lib/auth/session";
import { canManageTeam } from "@/lib/auth/team-roles";
import { NotificationsPage } from "@/components/notifications/notifications-page";
import { pushEnabled } from "@/server/notifications/push";
import { notificationsEnabled } from "@/server/notifications/flag";

export const dynamic = "force-dynamic";

export default async function Page() {
  if (!notificationsEnabled()) notFound();
  const session = await requireSession();
  return <NotificationsPage admin={canManageTeam(session.role)} push={pushEnabled() && !session.visiting} />;
}
