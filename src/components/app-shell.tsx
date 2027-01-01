"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { setMemoryOwner } from "@/lib/remembered";
import type { Branding } from "@/lib/branding";
import type { ThemePreference } from "@/lib/theme";
import type { NavPreferences } from "@/config/nav";
import { AppNav, MODULE_HOME } from "@/components/app-nav";
import { FormGuide, guideScope } from "@/components/form-guide";
import { ConfirmHost } from "@/components/ui/confirm";
import { DialogFocus } from "@/components/dialog-focus";
import { SelectMenu } from "@/components/select-menu";
import { AppHeader } from "@/components/app-header";
import { DeviceCache } from "@/components/device-cache";
import { QuickStart } from "@/components/quick-start";
import { OutcomeWindow } from "@/components/outcome-window";
import { PushBridge } from "@/components/notifications/push-bridge";
import { ReminderAlarm } from "@/components/reminders/reminder-alarm";
import { VisitingBanner } from "@/components/visiting-banner";
import { CommandPalette, useCommandPaletteShortcut } from "@/components/command-palette";
import { EffectsContext } from "@/components/effects/context";
import { EffectsHost } from "@/components/effects/effects-host";
import { useUnreadCount } from "@/components/use-unread-count";
import { useProjectTaskCounts } from "@/components/use-project-task-counts";
import { installSoftFocus } from "@/lib/soft-focus";
import { useSwipeMenu } from "@/lib/use-swipe-menu";
import { returnsToTab, useSwipeTabs } from "@/lib/use-swipe-tabs";
import { keyboardCovers, keyboardViewport } from "@/lib/keyboard-viewport";

const NAV_COLLAPSE_KEY = "lumark.nav.collapsed";
/** Lo que tarda el iPhone en subir o bajar el teclado, con margen. */
const KEYBOARD_SETTLE_MS = 1000;
const EDITABLE = "input, textarea, select, [contenteditable]";

/**
 * Cascaron de la app:
 *
 * - Escritorio (lg+): rail fijo de solo iconos medianos con tooltip al hover.
 * - Móvil/tableta: el lateral sale como cajón sobre un velo; la cabecera
 *   lleva hamburguesa y marca.
 *
 * La altura usa `100dvh` (no `100vh`) porque en el navegador móvil la barra de
 * direcciones se encoge al hacer scroll: con `vh` el compositor de la Bandeja
 * queda debajo del borde visible.
 */
export function AppShell({
  branding,
  businessLogoUrl,
  userName,
  avatar,
  role,
  theme,
  commit,
  agenda,
  notifications,
  push = false,
  navPreferences,
  deviceCache,
  deviceOwner,
  visiting = null,
  landingEnabled,
  effects = false,
  children,
}: {
  branding: Branding;
  businessLogoUrl?: string | null;
  userName: string;
  /** Icono de avatar elegido (cat/fox/lion/dog) o null para iniciales. */
  avatar?: string | null;
  role: string;
  theme: ThemePreference;
  /** Commit resuelto en el servidor (build-arg o variable de la plataforma). */
  commit?: string;
  /** Decidido en el servidor con `agendaEnabled()`: gobierna el menú. */
  agenda: boolean;
  /** Centro de notificaciones encendido (`NOTIFICATIONS`). */
  notifications: boolean;
  /** Avisos al celular (`FUNCIONES_NUEVAS=push`). */
  push?: boolean;
  /** Negocio ajeno en el que trabaja quien opera la instancia; null = el suyo. */
  visiting?: string | null;
  /** La página pública del inventario está encendida; administración puede encenderla. */
  landingEnabled: boolean;
  /** Microinteracciones (`FUNCIONES_NUEVAS=efectos`). */
  effects?: boolean;
  navPreferences: NavPreferences;
  /** Copia en el dispositivo para seguir trabajando si el servidor se cae. */
  deviceCache: boolean;
  /** Negocio y persona: la copia de una cuenta nunca se enseña a otra. */
  deviceOwner: string;
  children: React.ReactNode;
}) {
  // Lo recordado de los módulos es de esta persona, en este negocio y con este rol.
  setMemoryOwner(`${deviceOwner}:${role}:${visiting ?? ""}`);
  const pathname = usePathname();
  const [navOpen, setNavOpen] = useState(false);
  const [navCollapsed, setNavCollapsed] = useState(false);
  /** Primero lo vencido sin resultado; al cerrarlo, los accesos rápidos. */
  const [followedUp, setFollowedUp] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [viewport, setViewport] = useState<{ height?: string; offsetTop: string } | null>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const unread = useUnreadCount((change) => {
    // Carga completa: descarta lo que quedaba en pantalla y en memoria.
    if (change === "removed") window.location.replace("/login");
    else router.refresh();
  });
  const projectTaskCounts = useProjectTaskCounts();

  useEffect(() => {
    try {
      setNavCollapsed(window.localStorage.getItem(NAV_COLLAPSE_KEY) === "1");
    } catch {
      // Sin almacenamiento disponible, el menú arranca expandido.
    }
  }, []);

  const toggleCollapsedNavigation = useCallback(() => {
    setNavCollapsed((current) => {
      const next = !current;
      try {
        window.localStorage.setItem(NAV_COLLAPSE_KEY, next ? "1" : "0");
      } catch {
        // El estado sigue vigente durante la sesión.
      }
      return next;
    });
  }, []);

  const toggleNavigationFromHeader = useCallback(() => {
    if (window.matchMedia("(min-width: 1024px)").matches) {
      toggleCollapsedNavigation();
      return;
    }
    setNavOpen((current) => !current);
  }, [toggleCollapsedNavigation]);

  // El teclado virtual no siempre modifica 100dvh (especialmente iOS Safari).
  // El viewport visual sí: ajustar altura Y desplazamiento mantiene el
  // compositor pegado arriba del teclado, como en WhatsApp.
  //
  // Y SOLO si el teclado tapa lo que se escribe: al tocar un buscador de arriba,
  // el teclado se abre encima y ni la cabecera ni la página cambian de tamaño.
  //
  // SOLO con el teclado abierto. Safari deja `offsetTop` con un resto después
  // de cerrarlo, y al hacer zoom con los dedos el viewport visual también
  // encoge: aplicarlo siempre subía la app y recortaba el menú por abajo.
  //
  // Safari a veces avisa ANTES de tener las medidas finales y no vuelve a
  // avisar: la conversación quedaba fuera de la pantalla hasta arrastrarla. Por
  // eso se sigue midiendo, cuadro por cuadro, mientras el teclado se mueve.
  useEffect(() => {
    const vv = window.visualViewport;
    let frame = 0;
    let until = 0;
    // Una vez arriba se queda así hasta cerrar el teclado, para que no brinque.
    let lifted = false;
    const update = () => {
      const view = keyboardViewport();
      if (!view) { lifted = false; setViewport(null); return; }
      // Un formulario guiado se extiende detrás del teclado: no se encoge.
      // Sigue guiado al pasar por un grupo de botones, que no es un campo.
      const filling = guideScope(document.activeElement) !== null || document.querySelector("[data-filling]") !== null;
      const field = document.activeElement;
      const top = shellRef.current?.getBoundingClientRect().top ?? 0;
      if (field?.matches(EDITABLE) && keyboardCovers(field.getBoundingClientRect().bottom - top, view.height)) lifted = true;
      const height = filling || !lifted ? undefined : `${Math.round(view.height)}px`;
      const offsetTop = `${Math.round(view.offsetTop)}px`;
      setViewport((current) =>
        current && current.height === height && current.offsetTop === offsetTop ? current : { height, offsetTop }
      );
    };
    const tick = () => {
      update();
      frame = performance.now() < until ? requestAnimationFrame(tick) : 0;
    };
    const follow = () => {
      until = performance.now() + KEYBOARD_SETTLE_MS;
      if (!frame) tick();
    };
    const onFocus = (event: FocusEvent) => {
      if (event.target instanceof Element && event.target.matches(EDITABLE)) follow();
    };
    update();
    vv?.addEventListener("resize", follow);
    vv?.addEventListener("scroll", follow);
    window.addEventListener("resize", follow);
    document.addEventListener("focusin", onFocus);
    document.addEventListener("focusout", onFocus);
    return () => {
      cancelAnimationFrame(frame);
      vv?.removeEventListener("resize", follow);
      vv?.removeEventListener("scroll", follow);
      window.removeEventListener("resize", follow);
      document.removeEventListener("focusin", onFocus);
      document.removeEventListener("focusout", onFocus);
    };
  }, []);

  useEffect(() => installSoftFocus(document), []);
  useSwipeMenu(navOpen, setNavOpen, "menu-principal", returnsToTab);
  useSwipeTabs();

  // Montar de nuevo la pantalla la deja como al entrar: el chat abierto vuelve a la lista.
  const [visit, setVisit] = useState(0);
  useEffect(() => {
    const home = () => { setVisit((current) => current + 1); setNavOpen(false); };
    window.addEventListener(MODULE_HOME, home);
    return () => window.removeEventListener(MODULE_HOME, home);
  }, []);

  useCommandPaletteShortcut(useCallback(() => setSearchOpen((o) => !o), []));

  // Navegar = cerrar el cajón. Sin esto, tocar "Pipeline" deja el velo encima
  // de la pantalla recién cargada.
  useEffect(() => {
    setNavOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!navOpen && !searchOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setNavOpen(false);
        setSearchOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navOpen, searchOpen]);

  return (
    <EffectsContext.Provider value={effects}>
    <div
      className="app-shell group/shell fixed inset-x-0 top-0 flex h-dvh overflow-hidden bg-app"
      ref={shellRef}
      data-keyboard={viewport?.height ? "true" : undefined}
      style={viewport ? {
        height: viewport.height,
        transform: `translateY(${viewport.offsetTop})`,
      } : undefined}
    >
      {navOpen && (
        <button
          aria-label="Cerrar el menú"
          tabIndex={-1}
          onClick={() => setNavOpen(false)}
          className="fixed inset-0 z-40 bg-overlay lg:hidden"
        />
      )}

      <AppNav
        branding={branding}
        businessLogoUrl={businessLogoUrl}
        commit={commit}
        agenda={agenda}
        navPreferences={navPreferences}
        userName={userName}
        avatar={avatar}
        role={role}
        unread={unread}
        projectTaskCounts={projectTaskCounts}
        open={navOpen}
        collapsed={navCollapsed}
        onClose={() => setNavOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <AppHeader
          branding={branding}
          theme={theme}
          unread={unread}
          onOpenDrawer={toggleNavigationFromHeader}
          navOpen={navOpen}
          navCollapsed={navCollapsed}
          onOpenSearch={() => setSearchOpen(true)}
          notifications={notifications}
          navPreferences={navPreferences}
        />

        <DeviceCache enabled={deviceCache} owner={deviceOwner} />
        {push && <PushBridge />}

        {visiting && <VisitingBanner businessName={visiting} />}
        <main className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain"><Fragment key={visit}>{children}</Fragment></main>
      </div>

      <OutcomeWindow onSettled={() => setFollowedUp(true)} />
      {followedUp && <QuickStart userName={userName} role={role} navPreferences={navPreferences} agenda={agenda} landingEnabled={landingEnabled} />}
      <FormGuide />
      <DialogFocus />
      <SelectMenu />
      <ConfirmHost />
      {notifications && <ReminderAlarm />}
      <CommandPalette open={searchOpen} agenda={agenda} navPreferences={navPreferences} role={role} landingEnabled={landingEnabled} onOpenChange={setSearchOpen} />
      {effects && <EffectsHost />}
    </div>
    </EffectsContext.Provider>
  );
}
