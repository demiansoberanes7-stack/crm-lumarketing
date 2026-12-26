import { notFound } from "next/navigation";
import { SessionsClient } from "@/components/audit/sessions-client";
import { canManageTeam } from "@/lib/auth/team-roles";
import { requireSession } from "@/lib/auth/session";
import { auditEnabled } from "@/server/audit/flag";

export const dynamic = "force-dynamic";

export default async function Page() {
  if (!auditEnabled() || !canManageTeam((await requireSession()).role)) notFound();
  return <SessionsClient />;
}
