"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell, Building2, ChevronDown, Inbox, Menu, PanelLeftClose, PanelLeftOpen, Search, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import type { Branding } from "@/lib/branding";
import type { ThemePreference } from "@/lib/theme";
import { breadcrumbsFor } from "@/config/nav";
import { BrandLogo } from "@/components/brand-mark";
import { NotificationCenter } from "@/components/notifications/notification-center";
import { ThemeToggle } from "@/components/theme-toggle";
import { cn } from "@/lib/utils";
import type { NavPreferences } from "@/config/nav";

/**
 * Cabecera: a la izquierda la marca (móvil) o migas (escritorio); a la
 * derecha el buscador ⌘K, la campana de la Bandeja y el tema. En móvil la
 * hamburguesa abre el cajón.
 */
export function AppHeader({
  branding,
  theme,
  unread,
  onOpenDrawer,
  navOpen,
  navCollapsed,
  onOpenSearch,
  navPreferences,
  notifications,
}: {
  branding: Branding;
  theme: ThemePreference;
  unread: number | null;
  /** Abre/cierra el cajón móvil y expande/colapsa el rail de escritorio. */
  onOpenDrawer: () => void;
  navOpen: boolean;
  navCollapsed: boolean;
  onOpenSearch: () => void;
  navPreferences: NavPreferences;
  /** Con el centro de notificaciones, la campana es suya y la Bandeja usa su propio icono. */
  notifications: boolean;
}) {
  const pathname = usePathname();
  const crumbs = breadcrumbsFor(pathname, navPreferences);

  return (
    <header className="header-surface group-data-[keyboard=true]/shell:hidden sticky top-0 z-30 flex h-14 shrink-0 items-center gap-1 border-b px-2 pt-[env(safe-area-inset-top)] backdrop-blur-md sm:px-3">
      {/* Acceso permanente al menú: cajón en móvil y rail en escritorio. */}
      <button
        type="button"
        onClick={onOpenDrawer}
        aria-label={navOpen ? "Cerrar menú de navegación" : "Abrir menú de navegación"}
        aria-expanded={navOpen}
        title={navOpen ? "Cerrar menú de navegación" : "Abrir menú de navegación"}
        className="flex min-h-10 min-w-0 items-center gap-1.5 rounded-lg pr-1.5 text-text-2 hover:bg-accent hover:text-foreground lg:hidden"
      >
        <Menu className="h-5 w-5 shrink-0" strokeWidth={2} aria-hidden />
        <BrandLogo
          branding={branding}
          size="md"
          showMark={false}
          nameClassName="text-[22px] sm:text-[26px]"
        />
        <ChevronDown className="h-4 w-4 shrink-0 text-text-3" strokeWidth={2} />
      </button>

      <button
        type="button"
        onClick={onOpenDrawer}
        aria-label={navCollapsed ? "Abrir menú lateral" : "Contraer menú lateral"}
        aria-expanded={!navCollapsed}
        title={navCollapsed ? "Abrir menú lateral" : "Contraer menú lateral"}
        className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg text-text-2 hover:bg-accent hover:text-foreground lg:flex"
      >
        {navCollapsed ? (
          <PanelLeftOpen className="h-[18px] w-[18px]" strokeWidth={1.8} aria-hidden />
        ) : (
          <PanelLeftClose className="h-[18px] w-[18px]" strokeWidth={1.8} aria-hidden />
        )}
      </button>

      <div className="min-w-0 flex-1 lg:px-2">
        <nav aria-label="Migas de pan" className="hidden min-w-0 items-center gap-1.5 lg:flex">
          {crumbs.map((crumb, i) => (
            <span key={crumb.label} className="flex min-w-0 items-center gap-1.5">
              {i > 0 && <span className="text-text-3" aria-hidden>/</span>}
              {crumb.href && i < crumbs.length - 1 ? (
                <Link
                  href={crumb.href}
                  className="truncate text-sm text-text-2 hover:text-foreground"
                >
                  {crumb.label}
                </Link>
              ) : (
                <span className="truncate text-sm font-medium text-foreground">{crumb.label}</span>
              )}
            </span>
          ))}
        </nav>
      </div>

      <div className="flex shrink-0 items-center gap-0.5">
        <OrganizationSwitcher currentName={branding.name} />
        <button
          type="button"
          onClick={onOpenSearch}
          className="hidden min-h-9 items-center gap-2 rounded-lg border border-border bg-subtle px-2.5 text-sm text-text-3 transition-colors hover:border-border-strong hover:text-foreground md:flex"
          aria-label="Buscar sección (⌘K)"
        >
          <Search className="h-4 w-4" strokeWidth={1.8} />
          <span>Buscar</span>
          <kbd className="rounded border border-border bg-background px-1 py-0.5 font-mono text-[10px]">⌘K</kbd>
        </button>
        <button
          type="button"
          onClick={onOpenSearch}
          aria-label="Buscar sección (⌘K)"
          className="flex min-h-9 min-w-9 items-center justify-center rounded-lg text-text-2 hover:bg-accent hover:text-foreground md:hidden"
        >
          <Search className="h-[18px] w-[18px]" strokeWidth={1.8} />
        </button>
        <Link
          href="/inicio"
          aria-label="Agente"
          title="Agente"
          className="flex min-h-9 min-w-9 items-center justify-center rounded-lg text-text-2 hover:bg-accent hover:text-foreground"
        >
          <Sparkles className="h-[18px] w-[18px]" strokeWidth={1.8} />
        </Link>
        <Link
          href="/inbox"
          aria-label={unread ? `Bandeja: ${unread} sin leer` : "Bandeja"}
          className="relative flex min-h-9 min-w-9 items-center justify-center rounded-lg text-text-2 hover:bg-accent hover:text-foreground"
        >
          {notifications ? <Inbox className="h-[18px] w-[18px]" strokeWidth={1.8} /> : <Bell className="h-[18px] w-[18px]" strokeWidth={1.8} />}
          {unread ? (
            <span
              className={cn(
                "absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-danger px-1 text-[10px] font-bold text-white ring-2 ring-background"
              )}
            >
              {unread > 9 ? "9+" : unread}
            </span>
          ) : null}
        </Link>
        {notifications && <NotificationCenter />}
        <ThemeToggle initial={theme} className="min-h-9 min-w-9 rounded-lg hover:bg-accent" />
      </div>
    </header>
  );
}

type OrganizationOption = { id: string; name: string; active: boolean };

function OrganizationSwitcher({ currentName }: { currentName: string }) {
  const [organizations, setOrganizations] = useState<OrganizationOption[]>([]);
  const [switching, setSwitching] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/settings/organizations")
      .then((response) => response.ok ? response.json() as Promise<{ organizations?: OrganizationOption[] }> : null)
      .then((data) => {
        if (!cancelled) setOrganizations(data?.organizations ?? []);
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, []);

  if (organizations.length < 2) return null;

  async function switchOrganization(organizationId: string) {
    const current = organizations.find((organization) => organization.active)?.id;
    if (!organizationId || organizationId === current || switching) return;
    setSwitching(true);
    const response = await fetch("/api/settings/organizations", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ organizationId }),
    }).catch(() => null);
    if (response?.ok) window.location.reload();
    setSwitching(false);
  }

  return (
    <label className="hidden items-center gap-1.5 rounded-lg border border-border bg-subtle px-2 text-xs text-text-2 lg:flex" title={`Negocio activo: ${currentName}`}>
      <Building2 className="h-3.5 w-3.5 shrink-0" />
      <span className="sr-only">Negocio activo</span>
      <select
        aria-label="Cambiar negocio activo"
        value={organizations.find((organization) => organization.active)?.id ?? ""}
        disabled={switching}
        onChange={(event) => void switchOrganization(event.target.value)}
        className="max-w-36 bg-transparent py-1.5 text-xs font-medium outline-none"
      >
        {organizations.map((organization) => <option key={organization.id} value={organization.id}>{organization.name}</option>)}
      </select>
    </label>
  );
}
