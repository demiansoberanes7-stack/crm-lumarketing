import { requireSession } from "@/lib/auth/session";
import { canManageTeam } from "@/lib/auth/team-roles";
import { RemindersClient } from "@/components/reminders/reminders-client";

export const dynamic = "force-dynamic";

export default async function RemindersPage() {
  const session = await requireSession();
  return <RemindersClient userId={session.userId} admin={canManageTeam(session.role)} />;
}
