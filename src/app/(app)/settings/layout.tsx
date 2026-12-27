import { SettingsNav, SettingsTabs, type SettingsAccess } from "@/components/settings/settings-nav";
import { ConnectionBackLink } from "@/components/settings/connection-back-link";
import { PageHeader } from "@/components/page-header";
import { requireSession } from "@/lib/auth/session";
import { isInstanceOwner } from "@/server/auth/on-signup";
import { agendaEnabled } from "@/server/agenda/flag";
import { isPrimaryInstanceAdmin } from "@/server/global-channel/access";
import { globalChannelEnabled } from "@/server/global-channel/flag";
import { auditEnabled } from "@/server/audit/flag";
import { notificationsEnabled } from "@/server/notifications/flag";
import { featureOn } from "@/server/features";
import { hasPlan } from "@/server/saas/service";
import { getNavPreferences } from "@/server/nav-preferences";

export const dynamic = "force-dynamic";

export default async function SettingsLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const session = await requireSession();
  const navPreferences = await getNavPreferences(session.organizationId);
  const globalChannel = globalChannelEnabled() && (await isPrimaryInstanceAdmin(session));
  const operator = session.role === "owner" && (await isInstanceOwner(session.userId));
  const saas = featureOn("saas");
  const plan = saas && session.role === "owner" && (await hasPlan(session.organizationId));
  const access: SettingsAccess = { saas, plan, role: session.role, agenda: agendaEnabled(), notifications: notificationsEnabled(), audit: auditEnabled(), globalChannel, operator, navPreferences };
  return (
    <div className="flex h-full flex-col">
      <PageHeader className="settings-chrome" module="Sistema · Ajustes" title="Ajustes" />
      <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
        <SettingsNav {...access} />
        <div data-guided className="min-w-0 flex-1 overflow-y-auto p-4 sm:p-6">
          <SettingsTabs {...access} />
          {session.role === "owner" && <ConnectionBackLink />}
          {children}
        </div>
      </div>
    </div>
  );
}
