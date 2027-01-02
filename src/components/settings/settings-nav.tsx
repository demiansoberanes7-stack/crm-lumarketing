"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import { advisorSettingsModulesFor, isConnectionPage, type NavPreferences } from "@/config/nav";

type Tab = { href: string; label: string };
/** Un apartado del menú; sus pantallas son pestañas dentro de él. */
type Section = { label: string; tabs: Tab[] };

export type SettingsAccess = {
  role: string;
  agenda: boolean;
  notifications: boolean;
  /** Registro de actividad y sesiones (`AUDIT_LOG=on`). */
  audit: boolean;
  /** Administra la instancia principal con «Conexión Web» encendida; lo decide el servidor. */
  globalChannel: boolean;
  /** Opera la instancia: ve seguridad y rendimiento. */
  operator: boolean;
  /** Panel SaaS (`FUNCIONES_NUEVAS=saas`), para quien opera la instancia. */
  saas: boolean;
  /** El negocio tiene un plan asignado: su propietario lo consulta. */
  plan: boolean;
  navPreferences: NavPreferences;
};

const CONNECTIONS = "/settings/connections";
/** De cada persona: la contraseña con la que entra. La ven todos los roles. */
const ACCOUNT: Section = { label: "Mi cuenta", tabs: [{ href: "/settings/cuenta", label: "Mi cuenta" }] };

/**
 * Pocos apartados y sus pantallas adentro: veinte entradas seguidas no cabían en
 * el teléfono ni se entendían. Las direcciones no cambian. Marketing, WAHA y las
 * demás integraciones se abren desde las tarjetas de Conexiones.
 */
export function settingsSections({ role, agenda, notifications, audit, globalChannel, operator, saas, plan, navPreferences }: SettingsAccess): Section[] {
  const owner = role === "owner";
  if (!owner && role !== "admin") {
    // Cada cosa que el propietario le habilitó, directa. Con agenda, también su calendario personal.
    return [
      ACCOUNT,
      ...advisorSettingsModulesFor("member", navPreferences, agenda).map(({ href, label }) => ({ label, tabs: [{ href, label }] })),
      ...(agenda ? [{ label: "Mi calendario", tabs: [{ href: "/settings/google", label: "Mi calendario" }] }] : []),
    ];
  }
  const when = (condition: boolean, href: string, label: string): Tab[] => (condition ? [{ href, label }] : []);
  const sections: Section[] = [
    { label: "Panel SaaS", tabs: when(operator && saas, "/settings/saas", "Panel SaaS") },
    { label: "Mi negocio", tabs: [
      { href: "/settings/business", label: "Datos" },
      { href: "/settings/branding", label: "Marca" },
      { href: "/settings/ficha", label: "Fichas" },
      { href: "/settings/cotizaciones", label: "Cotizaciones" },
      ...when(owner && plan, "/settings/plan", "Mi plan"),
    ] },
    { label: "Mi panel", tabs: [
      ...when(owner, "/settings/modules", "Módulos"),
      ...when(owner, "/settings/inventory", "Inventario"),
      { href: "/settings/pipelines", label: "Pipelines" },
      { href: "/settings/suppliers", label: "Proveedores" },
      // El horario de atención es una decisión del negocio, no una credencial.
      ...when(agenda, "/settings/calendar", "Calendario"),
      ...when(agenda && !owner, "/settings/google", "Mi calendario"),
    ] },
    { label: "Equipo y permisos", tabs: [
      { href: "/settings/roles", label: "Roles y Permisos" },
      { href: "/settings/reparto", label: "Reparto de prospectos" },
      { href: "/settings/consents", label: "Consentimientos" },
      ...when(audit, "/settings/activity", "Actividad"),
      ...when(audit, "/settings/sessions", "Sesiones"),
    ] },
    { label: "Notificaciones", tabs: when(notifications, "/settings/notifications", "Notificaciones") },
    { label: "Agente IA", tabs: when(owner, "/settings/agent", "Agente IA") },
    { label: "Conexiones", tabs: [
      ...when(owner, CONNECTIONS, "Canales"),
      ...when(owner, "/settings/google-datos", "Google"),
      { href: "/settings/email", label: "Correo" },
      { href: "/settings/portales", label: "Página web" },
      { href: "/settings/integrations", label: "WordPress Panel CRM" },
      ...when(owner, "/settings/webhooks", "Webhooks"),
      ...when(globalChannel, "/settings/monitoreo-web", "Monitoreo web"),
    ] },
    { label: "Sistema", tabs: [
      ...when(operator, "/settings/performance", "Rendimiento y respaldos"),
      ...when(operator, "/settings/servicios", "Servicios externos"),
      ...when(operator, "/settings/security", "Seguridad"),
      ...when(owner, "/settings/diagnostics", "Diagnóstico"),
      ...when(owner, "/settings/data-cleanup", "Limpieza"),
    ] },
    ACCOUNT,
  ];
  return sections.filter((section) => section.tabs.length > 0);
}

/**
 * La pantalla más específica. Una conexión sin pestaña propia (WAHA, Instagram…)
 * enciende «Conexiones», que es de donde se llega.
 */
function currentTab(sections: Section[], pathname: string): string | undefined {
  const tabs = sections.flatMap((section) => section.tabs);
  return tabs.filter((tab) => pathname === tab.href || pathname.startsWith(`${tab.href}/`)).sort((a, b) => b.href.length - a.href.length)[0]?.href
    ?? (isConnectionPage(pathname) && tabs.some((tab) => tab.href === CONNECTIONS) ? CONNECTIONS : undefined);
}
const sectionOf = (sections: Section[], href: string | undefined) => sections.find((section) => section.tabs.some((tab) => tab.href === href));

export function SettingsNav(access: SettingsAccess) {
  const pathname = usePathname();
  const router = useRouter();
  const sections = settingsSections(access);
  const active = sectionOf(sections, currentTab(sections, pathname));

  return (
    <>
      <div className="settings-chrome border-b px-4 py-2 sm:hidden">
        <select
          aria-label="Sección de Ajustes"
          value={active?.label ?? ""}
          onChange={(event) => router.push(sections.find((section) => section.label === event.target.value)!.tabs[0]!.href)}
          className="h-11 w-full rounded-lg border border-input bg-card px-3 text-base font-medium"
        >
          {!active && <option value="" disabled>Elige una sección…</option>}
          {sections.map((section) => <option key={section.label} value={section.label}>{section.label}</option>)}
        </select>
      </div>
      <nav aria-label="Secciones de configuración" className="hidden w-52 shrink-0 flex-col gap-1 overflow-y-auto border-r p-3 sm:flex">
        {sections.map((section) => (
          <Link
            key={section.label}
            href={section.tabs[0]!.href}
            data-settings-section={section.label}
            aria-current={active === section ? "page" : undefined}
            className={cn(
              "flex min-h-10 w-full min-w-0 shrink-0 items-center break-words rounded-md px-3 py-1.5 text-sm leading-snug transition-colors",
              active === section ? "bg-secondary font-semibold text-foreground" : "font-medium text-text-2 hover:bg-accent hover:text-foreground"
            )}
          >
            {section.label}
          </Link>
        ))}
      </nav>
    </>
  );
}

/** Pestañas del apartado abierto. Con una sola pantalla no hay nada que elegir. */
export function SettingsTabs(access: SettingsAccess) {
  const pathname = usePathname();
  const sections = settingsSections(access);
  const current = currentTab(sections, pathname);
  const tabs = sectionOf(sections, current)?.tabs ?? [];
  const active = useRef<HTMLAnchorElement>(null);
  // En el teléfono la tira se recorre de lado: la abierta siempre queda a la vista.
  useEffect(() => {
    const link = active.current;
    const strip = link?.parentElement;
    if (link && strip) strip.scrollLeft = link.offsetLeft - (strip.clientWidth - link.clientWidth) / 2;
  }, [current]);
  const index = sections.findIndex((section) => section.tabs === tabs);
  const before = sections[index - 1]?.tabs.at(-1);
  const after = index < 0 ? undefined : sections[index + 1]?.tabs[0];
  // Deslizar en la orilla del apartado pasa al de junto; no se ven ni se leen.
  const beyond = (
    <div className="hidden" aria-hidden>
      {before && <Link href={before.href} data-swipe-beyond="-1" tabIndex={-1}>{before.label}</Link>}
      {after && <Link href={after.href} data-swipe-beyond="1" tabIndex={-1}>{after.label}</Link>}
    </div>
  );
  if (tabs.length < 2) return beyond;
  return (
    <>
    {beyond}
    <nav data-swipe-tabs aria-label="Pantallas de la sección" className="settings-chrome relative -mx-4 mb-4 flex gap-1.5 overflow-x-auto px-4 pb-1 sm:-mx-6 sm:px-6">
      {tabs.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          ref={tab.href === current ? active : undefined}
          data-settings-tab={tab.label}
          aria-current={tab.href === current ? "page" : undefined}
          className={cn(
            "inline-flex min-h-11 shrink-0 items-center rounded-full border px-4 text-sm transition-colors sm:min-h-9",
            tab.href === current ? "border-foreground bg-foreground font-semibold text-background" : "border-border bg-card font-medium text-text-2 hover:border-border-strong hover:text-foreground"
          )}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
    </>
  );
}
