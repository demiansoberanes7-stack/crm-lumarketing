"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { EMPTY_NAV_PREFERENCES, advisorSettingsModulesFor, type NavPreferences } from "@/config/nav";

type Tab = { href: string; label: string };
type TabGroup = { label: string; tabs: Tab[] };

// Ajustes generales no relacionados con credenciales o con la configuración global de IA.
const GENERAL_TABS: Tab[] = [
  { href: "/settings/branding", label: "Marca" },
  { href: "/settings/business", label: "Datos de Empresa" },
];

const MODULES_TAB: Tab = { href: "/settings/modules", label: "Módulos del panel" };
const INVENTORY_TAB: Tab = { href: "/settings/inventory", label: "Inventario" };
const SHEET_DESIGN_TAB: Tab = { href: "/settings/ficha", label: "Diseño de fichas comerciales" };
const ADVISOR_PORTALS_TAB: Tab = { href: "/settings/portales", label: "Vinculación de Web" };
const CONSENTS_TAB: Tab = { href: "/settings/consents", label: "Consentimientos" };

const ROLES_TABS: Tab[] = [
  { href: "/settings/roles", label: "Roles y Permisos" },
  { href: "/settings/pipelines", label: "Pipelines" },
];

// Configuración global de IA: solo la administra el owner.
const AI_TABS: Tab[] = [
  { href: "/settings/agent", label: "Agente" },
];

// Marketing, WAHA y Buzón no son pestañas del menú: se llega a ellas por las
// tarjetas de la página Conexiones (que enlaza a /settings/marketing, /settings/waha
// y /settings/email). El nav solo enseña el destino, no cada integración.
const CONNECTIONS_TAB: Tab = { href: "/settings/connections", label: "Conexiones" };
const EMAIL_TAB: Tab = { href: "/settings/email", label: "Correo" };

/**
 * El horario de atención vive en `/settings/calendar`, no en Conexiones: no es
 * una credencial, es una decisión del negocio. `bad4369` lo sacó del menú y
 * desde entonces la pantalla existía pero nadie podía abrirla. Solo con
 * `AGENDA`, porque sin la bandera la ruta responde 404.
 */
const CALENDAR_TAB: Tab = { href: "/settings/calendar", label: "Calendario" };

const CONNECT_TAB: Tab = { href: "/settings/integrations", label: "WordPress Panel CRM" };
/** Solo para quien administra la instancia principal; lo decide el servidor en el layout. */
const GLOBAL_CHANNEL_TAB: Tab = { href: "/settings/monitoreo-web", label: "Monitoreo y Conexión Web (Multi-Instancia)" };
const WEBHOOKS_TAB: Tab = { href: "/settings/webhooks", label: "Webhooks" };
/** Solo con `NOTIFICATIONS`: sin la bandera la ruta responde 404. */
const NOTIFICATIONS_TAB: Tab = { href: "/settings/notifications", label: "Notificaciones" };
const DIAGNOSTICS_TAB: Tab = { href: "/settings/diagnostics", label: "Diagnóstico" };
const DATA_CLEANUP_TAB: Tab = { href: "/settings/data-cleanup", label: "Limpieza de Datos" };

/**
 * Para un miembro, `/settings/google` no es una credencial del negocio: la
 * pantalla solo le enseña SU calendario personal, y Conexiones no es un destino
 * al que pueda llegar. Sin esta entrada no tendría forma de abrir la página más
 * que escribiendo la URL. Con `AGENDA`, porque sin la bandera responde 404.
 */
const PERSONAL_CALENDAR_TAB: Tab = { href: "/settings/google", label: "Mi calendario" };

export function SettingsNav({ owner = false, admin = false, agenda = false, notifications = false, globalChannel = false, navPreferences = EMPTY_NAV_PREFERENCES }: { owner?: boolean; admin?: boolean; agenda?: boolean; notifications?: boolean; globalChannel?: boolean; navPreferences?: NavPreferences }) {
  const pathname = usePathname();
  const activeTabRef = useRef<HTMLAnchorElement | null>(null);

  // Conexiones es el destino único de integraciones (sus tarjetas enlazan a las
  // páginas de cada una); Ajustes agrupa lo demás (marca, equipo, IA, webhooks, mantenimiento).
  const advisorModules = advisorSettingsModulesFor("member", navPreferences, agenda);
  const groups: TabGroup[] = owner
    ? [
        {
          label: "General",
          tabs: [...GENERAL_TABS, MODULES_TAB, INVENTORY_TAB, SHEET_DESIGN_TAB, ...AI_TABS],
        },
        {
          label: "Roles y Permisos",
          tabs: [...ROLES_TABS, CONSENTS_TAB],
        },
        {
          label: "Conexiones",
          tabs: [CONNECTIONS_TAB, CONNECT_TAB, ADVISOR_PORTALS_TAB, EMAIL_TAB],
        },
        {
          label: "Operación",
          tabs: [
            ...(agenda ? [CALENDAR_TAB] : []),
            ...(notifications ? [NOTIFICATIONS_TAB] : []),
            WEBHOOKS_TAB,
            DIAGNOSTICS_TAB,
            DATA_CLEANUP_TAB,
          ],
        },
      ]
    : !admin
      ? [{ label: "Configuración habilitada", tabs: [...advisorModules.map(({ href, label }) => ({ href, label })), ...(agenda ? [PERSONAL_CALENDAR_TAB] : [])] }]
      : [
        {
          label: "General",
          tabs: [...GENERAL_TABS, SHEET_DESIGN_TAB],
        },
        ...(admin ? [{ label: "Roles y Permisos", tabs: ROLES_TABS }] : []),
        ...(admin ? [{ label: "Comunicación", tabs: [CONSENTS_TAB] }] : []),
        { label: "Conexiones", tabs: [CONNECT_TAB, ADVISOR_PORTALS_TAB, EMAIL_TAB] },
        {
          label: "Operación",
          tabs: [...(agenda ? [CALENDAR_TAB, PERSONAL_CALENDAR_TAB] : []), ...(notifications ? [NOTIFICATIONS_TAB] : [])],
        },
      ];

  if (globalChannel) groups.push({ label: "Instancias", tabs: [GLOBAL_CHANNEL_TAB] });

  useEffect(() => {
    if (window.matchMedia("(max-width: 639px)").matches) {
      activeTabRef.current?.scrollIntoView({ block: "nearest", inline: "center" });
    }
  }, [pathname]);

  return (
    <nav
      aria-label="Secciones de configuración"
      className="flex shrink-0 gap-1 overflow-x-auto scroll-smooth border-b p-2 sm:w-48 sm:flex-col sm:gap-4 sm:overflow-visible sm:border-b-0 sm:border-r sm:p-3"
    >
      {groups.map((group) => (
        <div key={group.label} data-settings-group={group.label} className="flex shrink-0 gap-1 sm:flex-col sm:gap-1">
          <p
            className="hidden shrink-0 px-3 pb-1 text-[11px] font-semibold uppercase tracking-wide text-text-3 sm:block"
            aria-hidden="true"
          >
            {group.label}
          </p>
          {group.tabs.map((t) => (
            <Link
              key={t.href}
              href={t.href}
              data-settings-tab={t.label}
              ref={pathname.startsWith(t.href) ? activeTabRef : undefined}
              className={cn(
                "flex min-h-11 min-w-0 shrink-0 items-center whitespace-nowrap rounded-sm px-3 text-[13.5px] font-semibold leading-snug transition-colors sm:w-full sm:whitespace-normal sm:break-words",
                pathname.startsWith(t.href)
                  ? "bg-brand-tint text-brand-text"
                  : "text-text-2 hover:bg-accent hover:text-foreground"
              )}
            >
              {t.label}
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );
}
