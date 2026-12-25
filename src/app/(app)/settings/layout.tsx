import { SettingsNav } from "@/components/settings/settings-nav";
import { ConnectionBackLink } from "@/components/settings/connection-back-link";
import { PageHeader } from "@/components/page-header";
import { requireSession } from "@/lib/auth/session";
import { agendaEnabled } from "@/server/agenda/flag";
import { isPrimaryInstanceAdmin } from "@/server/global-channel/access";
import { globalChannelEnabled } from "@/server/global-channel/flag";
import { getNavPreferences } from "@/server/nav-preferences";

export const dynamic = "force-dynamic";

export default async function SettingsLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const session = await requireSession();
  const navPreferences = await getNavPreferences(session.organizationId);
  const globalChannel = globalChannelEnabled() && (await isPrimaryInstanceAdmin(session));
  return (
    <div className="flex h-full flex-col">
      <div data-guide-hide className="contents">
        <PageHeader module="Sistema · Ajustes" title="Ajustes" />
      </div>
      <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
        <div data-guide-hide className="contents">
          <SettingsNav owner={session.role === "owner"} admin={session.role === "admin"} agenda={agendaEnabled()} globalChannel={globalChannel} navPreferences={navPreferences} />
        </div>
        <div data-guided className="min-w-0 flex-1 overflow-y-auto p-4 sm:p-6">
          {session.role === "owner" && <ConnectionBackLink />}
          {children}
        </div>
      </div>
    </div>
  );
}
