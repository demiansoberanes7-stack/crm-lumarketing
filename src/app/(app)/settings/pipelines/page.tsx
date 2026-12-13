import { notFound } from "next/navigation";
import { PipelinesSettingsClient } from "@/components/settings/pipelines-settings-client";
import { requireSession } from "@/lib/auth/session";
import { canManageTeam } from "@/lib/auth/team-roles";

export const dynamic = "force-dynamic";

export default async function PipelinesSettingsPage() {
  const session = await requireSession();
  if (!canManageTeam(session.role)) notFound();
  return <PipelinesSettingsClient />;
}
