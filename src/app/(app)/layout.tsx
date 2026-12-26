import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { getSessionOrNull, getOrphanSession, getViewer } from "@/lib/auth/session";
import { normalizeThemePreference, THEME_COOKIE } from "@/lib/theme";
import { getBranding } from "@/server/branding";
import { getBusinessSettings } from "@/server/business-settings";
import { agendaEnabled } from "@/server/agenda/flag";
import { notificationsEnabled } from "@/server/notifications/flag";
import { getNavPreferences } from "@/server/nav-preferences";
import { EMPTY_NAV_PREFERENCES } from "@/config/nav";
import { deviceCacheEnabled } from "@/server/device-cache";
import { AppShell } from "@/components/app-shell";
import { ModuleAccessGate } from "@/components/module-access-gate";
import { resolveBuildCommit } from "@/lib/version";

export default async function AppLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const session = await getSessionOrNull();
  if (!session) {
    // Hay sesión pero ningún negocio todavía (alta pública reciente, o cuenta de
    // cliente aún sin nombrar): mandarlo a /login lo dejaría en un bucle
    // /login → /inbox → /login porque el alta ya abrió sesión válida.
    redirect((await getOrphanSession()) ? "/crear-negocio" : "/login");
  }
  const [branding, business, navPreferences] = await Promise.all([
    getBranding(session.organizationId),
    getBusinessSettings(session.organizationId),
    getNavPreferences(session.organizationId).catch(() => EMPTY_NAV_PREFERENCES),
  ]);
  const viewer = await getViewer();
  const theme = normalizeThemePreference(
    (await cookies()).get(THEME_COOKIE)?.value
  );

  return (
    <AppShell
      branding={branding}
      businessLogoUrl={business.logoUrl || null}
      userName={viewer?.name || "Usuario"}
      avatar={viewer?.image ?? null}
      role={session.role}
      theme={theme}
      commit={resolveBuildCommit()}
      agenda={agendaEnabled()}
      notifications={notificationsEnabled()}
      navPreferences={navPreferences}
      // La información de un cliente visitado no se queda en este dispositivo.
      deviceCache={deviceCacheEnabled() && !session.visiting}
      deviceOwner={`${session.organizationId}:${session.userId}`}
      visiting={session.visiting ?? null}
    >
      <ModuleAccessGate role={session.role} navPreferences={navPreferences} agenda={agendaEnabled()}>
        {children}
      </ModuleAccessGate>
    </AppShell>
  );
}
