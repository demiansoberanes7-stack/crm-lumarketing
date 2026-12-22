"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import type { ModuleId, RoleId, RolePermissionsMatrix } from "@/types/crm";
import { hasPermission } from "@/lib/crm/crmLogic";
import { cn } from "@/lib/utils";

type Tab = { href: string; label: string; module?: ModuleId };
type TabGroup = { label: string; tabs: Tab[] };
type Access = { role: string; permissions: RolePermissionsMatrix };

// Ajustes generales no relacionados con credenciales o con la configuración global de IA.
const CORE_TABS: Tab[] = [
  { href: "/settings/branding", label: "Marca", module: "configuracion" },
  { href: "/settings/business", label: "Datos de Empresa", module: "configuracion" },
  { href: "/settings/team", label: "Equipo", module: "roles" },
  { href: "/settings/roles", label: "Roles y Permisos", module: "roles" },
];

// Configuración global de IA: solo la administra el owner.
const AI_TABS: Tab[] = [
  { href: "/settings/copiloto", label: "Copiloto" },
  { href: "/settings/agent", label: "Agente" },
];

// Marketing, WAHA y Buzón no son pestañas del menú: se llega a ellas por las
// tarjetas de la página Conexiones (que enlaza a /settings/marketing, /settings/waha
// y /settings/email). El nav solo enseña el destino, no cada integración.
const CONNECTIONS_TAB: Tab = { href: "/settings/connections", label: "Conexiones" };

/** El horario de atención vive en `/settings/calendar`, no en Conexiones. */
const CALENDAR_TAB: Tab = { href: "/settings/calendar", label: "Calendario", module: "agenda" };

const WEBHOOKS_TAB: Tab = { href: "/settings/webhooks", label: "Webhooks" };
const DIAGNOSTICS_TAB: Tab = { href: "/settings/diagnostics", label: "Diagnóstico" };
const DATA_CLEANUP_TAB: Tab = { href: "/settings/data-cleanup", label: "Limpieza de Datos" };

/** Para un miembro, `/settings/google` es su calendario personal. */
const PERSONAL_CALENDAR_TAB: Tab = { href: "/settings/google", label: "Mi calendario", module: "agenda" };

function productRole(role: string): RoleId | null {
  const normalized = role.trim().toLowerCase();
  if (normalized === "owner" || normalized === "admin" || normalized === "administrador") {
    return "administrador";
  }
  if (normalized === "member" || normalized === "asesor") return "asesor";
  return null;
}

function canView(tab: Tab, access: Access): boolean {
  if (!tab.module) return access.role === "owner";
  if (access.role === "owner") return true;
  const role = productRole(access.role);
  return Boolean(role && hasPermission(access.permissions, role, tab.module, "view"));
}

export function SettingsNav({ owner = false, agenda = false, role, permissions }: {
  owner?: boolean;
  agenda?: boolean;
  role: string;
  permissions: RolePermissionsMatrix;
}) {
  const pathname = usePathname();
  const activeTabRef = useRef<HTMLAnchorElement | null>(null);
  const access = { role, permissions };
  const coreTabs = CORE_TABS.filter((tab) => canView(tab, access));

  const groups: TabGroup[] = owner
    ? [
        { label: "Conexiones", tabs: [CONNECTIONS_TAB] },
        {
          label: "Ajustes",
          tabs: [
            ...AI_TABS,
            ...coreTabs,
            ...(agenda ? [CALENDAR_TAB] : []),
            WEBHOOKS_TAB,
            DIAGNOSTICS_TAB,
            DATA_CLEANUP_TAB,
          ],
        },
      ]
    : [
        {
          label: "Ajustes",
          tabs: [...coreTabs, ...(agenda ? [PERSONAL_CALENDAR_TAB] : [])],
        },
      ];

  useEffect(() => {
    if (window.matchMedia("(max-width: 639px)").matches) {
      activeTabRef.current?.scrollIntoView({ block: "nearest", inline: "center" });
    }
  }, [pathname]);

  return (
    <nav
      aria-label="Secciones de configuración"
      className="flex shrink-0 gap-1 overflow-x-auto border-b bg-subtle px-2 pb-2 pt-2 sm:w-56 sm:flex-col sm:gap-5 sm:overflow-visible sm:border-b-0 sm:border-r sm:p-3"
    >
      {groups.map((group) => (
        <div key={group.label} className="flex shrink-0 gap-1 sm:flex-col sm:gap-1">
          <p
            className="hidden shrink-0 px-3 pb-1 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-text-3 sm:block"
            aria-hidden="true"
          >
            {group.label}
          </p>
          {group.tabs.map((tab) => {
            const active = pathname.startsWith(tab.href);
            return (
              <Link
                key={tab.href}
                href={tab.href}
                ref={active ? activeTabRef : undefined}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "ui-tab min-h-11 scroll-mx-4 sm:min-h-10 sm:w-full sm:justify-start sm:px-3 sm:text-[13px]",
                  active
                    ? "bg-brand-tint text-brand-text shadow-xs"
                    : "text-text-2 hover:bg-hover hover:text-foreground"
                )}
              >
                {tab.label}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
