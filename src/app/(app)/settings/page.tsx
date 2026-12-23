import { redirect } from "next/navigation";
import { advisorSettingsModulesFor } from "@/config/nav";
import { requireSession } from "@/lib/auth/session";
import { agendaEnabled } from "@/server/agenda/flag";
import { getNavPreferences } from "@/server/nav-preferences";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const session = await requireSession();
  if (session.role === "owner") redirect("/settings/connections");
  if (session.role === "admin") redirect("/settings/business");
  const agenda = agendaEnabled();
  const [first] = advisorSettingsModulesFor(session.role, await getNavPreferences(session.organizationId), agenda);
  if (first) redirect(first.href);
  if (agenda) redirect("/settings/google");
  return <p className="text-sm text-text-2">El propietario todavía no ha habilitado ajustes para tu rol.</p>;
}
