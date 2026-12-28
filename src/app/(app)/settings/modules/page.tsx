import { redirect } from "next/navigation";
import { ModulesSettingsClient } from "@/components/settings/modules-settings-client";
import { requireSession } from "@/lib/auth/session";
import { agendaEnabled } from "@/server/agenda/flag";
import { featureOn } from "@/server/features";
import { enabledChannels } from "@/server/channels/enabled";

export const dynamic = "force-dynamic";

export default async function ModulesSettingsPage() {
  const session = await requireSession();
  if (session.role !== "owner") redirect("/settings");
  return <ModulesSettingsClient agenda={agendaEnabled()} ads={featureOn("ads")} availableChannels={[...enabledChannels()]} />;
}
