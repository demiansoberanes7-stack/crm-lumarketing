import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { getSessionOrNull, getOrphanSession, getViewer, isSessionSuspended } from "@/lib/auth/session";
import { normalizeThemePreference, THEME_COOKIE } from "@/lib/theme";
import { DEFAULT_BRANDING } from "@/lib/branding";
import { faviconCacheKey } from "@/lib/favicon";
import { getBranding, getBrandingContextForRequest } from "@/server/branding";
import { inventoryLandingEnabled } from "@/server/catalog/inventory-landing";
import { getBusinessSettings } from "@/server/business-settings";
import { agendaEnabled } from "@/server/agenda/flag";
import { notificationsEnabled } from "@/server/notifications/flag";
import { pushEnabled } from "@/server/notifications/push";
import { getNavPreferences } from "@/server/nav-preferences";
import { EMPTY_NAV_PREFERENCES, withoutModules } from "@/config/nav";
import { featureOn } from "@/server/features";
import { deviceCacheEnabled } from "@/server/device-cache";
import { AppShell } from "@/components/app-shell";
import { ModuleAccessGate } from "@/components/module-access-gate";
import { resolveBuildCommit } from "@/lib/version";

/** El CRM se puede poner en la pantalla de inicio; las páginas públicas no. */
export async function generateMetadata(): Promise<Metadata> {
  if (!pushEnabled()) return {};
  // Cambia con el icono: sin esto el teléfono instala el anterior, que tenía guardado.
  const context = await getBrandingContextForRequest().catch(() => null);
  const version = faviconCacheKey(context?.branding ?? DEFAULT_BRANDING);
  return {
    applicationName: "ARVEO CRM",
    manifest: `/arveo.webmanifest?v=${encodeURIComponent(version)}`,
    appleWebApp: { capable: true, title: "ARVEO CRM", statusBarStyle: "default" },
    icons: { apple: { url: `/api/branding/app-icon?size=180&v=${encodeURIComponent(version)}`, sizes: "180x180" } },
  };
}

export default async function AppLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const session = await getSessionOrNull();
  if (!session) {
    // Hay sesión pero ningún negocio todavía (alta pública reciente, o cuenta de
    // cliente aún sin nombrar): mandarlo a /login lo dejaría en un bucle
    // /login → /inbox → /login porque el alta ya abrió sesión válida.
    if (await isSessionSuspended()) redirect("/suspendido");
    redirect((await getOrphanSession()) ? "/crear-negocio" : "/login");
  }
  const [branding, business, savedPreferences, landingEnabled] = await Promise.all([
    getBranding(session.organizationId),
    getBusinessSettings(session.organizationId),
    getNavPreferences(session.organizationId).catch(() => EMPTY_NAV_PREFERENCES),
    inventoryLandingEnabled(session.organizationId).catch(() => false),
  ]);
  const navPreferences = withoutModules(savedPreferences, { ads: featureOn("ads") });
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
      push={notificationsEnabled() && pushEnabled()}
      navPreferences={navPreferences}
      // La información de un cliente visitado no se queda en este dispositivo.
      deviceCache={deviceCacheEnabled() && !session.visiting}
      deviceOwner={`${session.organizationId}:${session.userId}`}
      visiting={session.visiting ?? null}
      landingEnabled={landingEnabled}
      effects={featureOn("efectos")}
    >
      <ModuleAccessGate role={session.role} navPreferences={navPreferences} agenda={agendaEnabled()}>
        {children}
      </ModuleAccessGate>
    </AppShell>
  );
}
