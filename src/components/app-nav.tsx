"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Cat, ChevronsUpDown, Crown, Dog, PawPrint, X } from "lucide-react";
import type { Branding } from "@/lib/branding";
import { cn, initials } from "@/lib/utils";
import { BusinessLogo } from "@/components/business-logo";
import { signOut } from "@/lib/auth/client";
import { pendingWrites, wipeDevice } from "@/lib/device-cache";
import { forgetThisDevice } from "@/lib/push-client";
import {
  isNavActive,
  navSectionsFor,
  type NavPreferences,
  type NavItem,
} from "@/config/nav";
import { APP_VERSION, BUILD_COMMIT, versionLabel } from "@/lib/version";
import { teamRoleLabel } from "@/lib/auth/team-roles";
import type { ProjectTaskCounts } from "@/components/use-project-task-counts";
import { confirmAction, showProblem } from "@/components/ui/confirm";

/**
 * Un renglón del menú.
 *
 * `collapsed` solo aplica a escritorio: en el cajón móvil la etiqueta siempre
 * se ve, porque ahí no hay tooltip que la sustituya.
 */
/** Si todo el grupo es de una sola clase de pantalla, su rótulo también. */
function sharedDevice(items: NavItem[]) {
  const device = items[0]?.device;
  return items.every((item) => item.device === device) ? device : undefined;
}

function navItemClass(active: boolean, collapsed: boolean, pillReady: boolean) {
  return cn(
    "group relative flex items-center rounded-lg text-lg lg:text-[13.5px] font-semibold transition-colors duration-200",
    collapsed
      ? "min-h-14 gap-4 px-3 py-2 lg:min-h-11 lg:w-11 lg:gap-[10px] lg:justify-center lg:px-0"
      : "min-h-14 gap-4 px-3 py-2 lg:min-h-10 lg:gap-[10px] lg:px-2.5",
    // El fondo lo pinta la píldora deslizante; el propio solo cubre el instante
    // previo a medirla y la navegación con teclado.
    active
      ? cn("text-foreground", !pillReady && "bg-brand-tint")
      : "text-text-2 hover:text-foreground focus-visible:bg-accent"
  );
}

/** Distancia (px) a la que un icono deja de notar el cursor. */
const DOCK_REACH = 96;

/** Aumento de un icono del rail plegado según lo cerca que esté el cursor. */
export function dockScale(distance: number): number {
  const near = Math.max(0, 1 - Math.abs(distance) / DOCK_REACH);
  return 1 + 0.42 * near * near * (3 - 2 * near);
}

/**
 * Coloca una píldora sobre un renglón. El borde que va por delante llega antes
 * que el de atrás, y por eso la píldora se estira al desplazarse.
 */
function placePill(pill: HTMLElement, row: HTMLElement, content: HTMLElement, animate: boolean) {
  const box = row.getBoundingClientRect();
  const frame = content.getBoundingClientRect();
  const top = box.top - frame.top;
  const down = top >= (parseFloat(pill.style.top) || 0);
  pill.style.transitionProperty = animate ? "top, bottom, opacity" : "opacity";
  pill.style.transitionDuration = down ? "420ms, 230ms, 180ms" : "230ms, 420ms, 180ms";
  pill.style.top = `${top}px`;
  pill.style.bottom = `${frame.bottom - box.bottom}px`;
  pill.style.left = `${box.left - frame.left}px`;
  pill.style.width = `${box.width}px`;
  pill.style.opacity = "1";
}

/**
 * Centro vertical del renglón dentro del `<aside>`.
 *
 * El globo dejó de ser hijo del enlace: el `nav` es la región con scroll y un
 * contenedor de scroll recorta todo lo que asoma de su caja, incluidos los
 * tooltips que salen a la derecha del rail.
 */
export function tooltipTop(
  item: { top: number; height: number },
  aside: { top: number }
): number {
  return item.top - aside.top + item.height / 2;
}

function BearIcon({ className, strokeWidth = 1.8 }: { className?: string; strokeWidth?: number }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="6.2" cy="7" r="2.5" />
      <circle cx="17.8" cy="7" r="2.5" />
      <path d="M4 13a8 8 0 1 1 16 0v1a8 8 0 0 1-16 0v-1Z" />
      <path d="M9 12h.01M15 12h.01" />
      <ellipse cx="12" cy="15" rx="3.5" ry="2.5" />
      <path d="M11 14.5a1 1 0 0 1 2 0M10 17c1.2.8 2.8.8 4 0" />
    </svg>
  );
}

const AVATARS = [
  { id: "cat", Icon: Cat, label: "Gato" },
  { id: "fox", Icon: PawPrint, label: "Zorro" },
  { id: "lion", Icon: Crown, label: "León" },
  { id: "dog", Icon: Dog, label: "Perro" },
  { id: "bear", Icon: BearIcon, label: "Osito" },
] as const;

type AvatarId = (typeof AVATARS)[number]["id"];

function avatarOption(value: string | null | undefined) {
  return AVATARS.find((option) => option.id === (value === "wolf" ? "bear" : value)) ?? null;
}

const VERSION_CLASS =
  "mt-2 hidden text-center font-mono text-[10px] tracking-[0.06em] text-text-2 lg:block";

/** Se tocó en el menú el módulo que ya está abierto: vuelve a su pantalla principal. */
export const MODULE_HOME = "crm:inicio-del-modulo";

export function AppNav({
  branding,
  businessLogoUrl,
  userName,
  avatar: initialAvatar,
  role,
  commit,
  agenda,
  navPreferences,
  unread,
  projectTaskCounts,
  open = false,
  collapsed,
  onClose,
}: {
  branding: Branding;
  businessLogoUrl?: string | null;
  userName: string;
  /** Icono elegido por el usuario; null = iniciales. */
  avatar?: string | null;
  role: string;
  /**
   * Commit resuelto en el servidor. Gana al de build porque puede venir de la
   * plataforma cuando quien construyó no lo pasó como build-arg.
   */
  commit?: string;
  /** Si `/bookings` existe en esta instancia. Sin bandera, el enlace daría 404. */
  agenda: boolean;
  navPreferences: NavPreferences;
  /**
   * Mensajes sin leer del badge. Llega del cascarón, que es el único que se
   * suscribe a `/api/events`: cuando el rail abría su propia suscripción, cada
   * pestaña gastaba dos conexiones SSE y con dos pestañas se agotaba el tope
   * por negocio (el badge dejaba de actualizarse sin avisar).
   */
  unread: number | null;
  projectTaskCounts: ProjectTaskCounts | null;
  /** Solo aplica por debajo de `lg`: en escritorio el lateral es fijo. */
  open?: boolean;
  /** Preferencia de rail expandido/colapsado, compartida con el botón global. */
  collapsed: boolean;
  onClose?: () => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [showVersion, setShowVersion] = useState(false);
  const [avatar, setAvatar] = useState<string | null>(initialAvatar ?? null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [savingAvatar, setSavingAvatar] = useState<AvatarId | "reset" | null>(null);
  const selectedAvatar = avatarOption(avatar);
  const SelectedAvatarIcon = selectedAvatar?.Icon;
  const asideRef = useRef<HTMLElement>(null);
  const navRef = useRef<HTMLElement>(null);

  // Al abrir el cajón, la sección actual queda a la vista y no cortada en el borde.
  useEffect(() => {
    if (!open) return;
    navRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "center" });
  }, [open]);

  const contentRef = useRef<HTMLDivElement>(null);
  const activePillRef = useRef<HTMLSpanElement>(null);
  const hoverPillRef = useRef<HTMLSpanElement>(null);
  const [pillReady, setPillReady] = useState(false);

  /** `null` = la sección actual no está en el menú. */
  const syncActivePill = useCallback((animate: boolean) => {
    const content = contentRef.current;
    const pill = activePillRef.current;
    if (!content || !pill) return;
    const row = content.querySelector<HTMLElement>('[aria-current="page"]');
    if (!row) {
      pill.style.opacity = "0";
      return;
    }
    placePill(pill, row, content, animate && pill.style.opacity === "1");
  }, []);

  const hideHover = useCallback(() => {
    if (hoverPillRef.current) hoverPillRef.current.style.opacity = "0";
  }, []);

  function hoverRow(row: HTMLElement) {
    const content = contentRef.current;
    const pill = hoverPillRef.current;
    if (!content || !pill) return;
    placePill(pill, row, content, pill.style.opacity === "1");
  }

  // Rail plegado: los iconos crecen al acercarse el cursor.
  const dockFrame = useRef(0);
  function magnify(pointerY: number | null) {
    cancelAnimationFrame(dockFrame.current);
    dockFrame.current = requestAnimationFrame(() => {
      const icons = [...(contentRef.current?.querySelectorAll<SVGElement>("[data-nav-icon]") ?? [])];
      const still = pointerY === null || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const scales = icons.map((icon) => {
        if (still) return "";
        // Se mide el renglón, no el icono: su caja ya viene aumentada.
        const box = icon.parentElement!.getBoundingClientRect();
        return `scale(${dockScale(pointerY - box.top - box.height / 2).toFixed(3)})`;
      });
      icons.forEach((icon, index) => { icon.style.transform = scales[index] ?? ""; });
    });
  }

  function leaveNav() {
    hideHover();
    magnify(null);
  }

  /**
   * Etiqueta del renglón bajo el cursor y su centro vertical. Vive en el
   * `<aside>`, no en el renglón, porque el `nav` ahora tiene scroll.
   */
  const [tip, setTip] = useState<{ label: string; top: number } | null>(null);
  function showTip(target: HTMLElement, label: string) {
    if (!collapsed) return;
    const aside = asideRef.current;
    if (!aside) return;
    setTip({
      label,
      top: tooltipTop(target.getBoundingClientRect(), aside.getBoundingClientRect()),
    });
  }

  async function chooseAvatar(value: AvatarId | null) {
    setSavingAvatar(value ?? "reset");
    const res = await fetch("/api/settings/avatar", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ avatar: value }),
    }).catch(() => null);
    setSavingAvatar(null);
    if (!res?.ok) return;
    setAvatar(value);
    setPickerOpen(false);
  }

  async function logout() {
    const unsaved = (await pendingWrites()).length;
    const accepted = await confirmAction({
      title: "¿Cerrar sesión?",
      description: unsaved > 0
        ? `Tienes ${unsaved === 1 ? "1 cambio" : `${unsaved} cambios`} sin guardar en este dispositivo y se ${unsaved === 1 ? "borrará" : "borrarán"}.`
        : undefined,
      confirmLabel: "Cerrar sesión",
      tone: unsaved > 0 ? "danger" : "default",
    });
    if (!accepted) return;
    await forgetThisDevice().catch(() => undefined);
    const result = await signOut().catch(() => null);
    // Las copias se borran aunque el servidor no conteste.
    await wipeDevice();
    if (!result || result.error) {
      await showProblem(
        "La sesión sigue abierta",
        "El CRM no responde. Lo guardado en este dispositivo ya se borró; vuelve a cerrar sesión en unos minutos."
      );
      return;
    }
    router.push("/login");
    router.refresh();
  }

  const sha = commit || BUILD_COMMIT;
  // El menú de ESTA instancia, agrupado: «Citas» solo existe donde la agenda
  // está encendida; sin la bandera, /bookings responde 404.
  const sections = useMemo(
    // Ajustes se abre desde el bloque de la persona, al pie.
    () => navSectionsFor({ agenda }, navPreferences, role)
      .map((section) => ({ ...section, items: section.items.filter((item) => item.href !== "/settings") }))
      .filter((section) => section.items.length > 0),
    [agenda, navPreferences, role]
  );

  useLayoutEffect(() => {
    syncActivePill(true);
    hideHover();
    setPillReady(true);
  }, [pathname, sections, syncActivePill, hideHover]);

  // Plegar el menú o recibir la lista de proyectos mueve los renglones: la
  // píldora los acompaña sin animarse.
  useEffect(() => {
    const content = contentRef.current;
    if (!content) return;
    let first = true;
    const observer = new ResizeObserver(() => {
      if (first) { first = false; return; }
      syncActivePill(false);
      hideHover();
    });
    observer.observe(content);
    return () => observer.disconnect();
  }, [syncActivePill, hideHover]);

  useEffect(() => {
    if (!collapsed) magnify(null);
    return () => cancelAnimationFrame(dockFrame.current);
  }, [collapsed]);

  return (
    <aside
      id="menu-principal"
      ref={asideRef}
      // Móvil: cajón que se desliza desde la izquierda (siempre montado, así
      // la transición corre en ambos sentidos). Escritorio: columna con
      // etiquetas (248px) o rail de iconos (76px) según la preferencia.
      //
      // `lg:relative` y no `lg:static`: el globo del tooltip se posiciona
      // contra este borde para poder salir del rail sin que el scroll del
      // `nav` lo recorte.
      //
      // `lg:z-40` y no `lg:z-auto`: el `lg:translate-x-0` de abajo deja de ser
      // un adorno — un `transform` convierte al `<aside>` en contexto de
      // apilamiento, así que el `z-50` del globo solo vale DENTRO del rail. Fuera
      // de él, el rail competía con `z-auto` (0) contra la cabecera `sticky z-30`
      // que viene después en el DOM, y por eso el nombre del módulo salía
      // pintado por detrás. 40 queda por encima de la cabecera (30) y por
      // debajo de los diálogos de página (50) y del ⌘K (70), que sí deben tapar.
      className={cn(
        "fixed inset-y-0 left-0 z-50 flex shrink-0 flex-col overflow-hidden border-r bg-subtle pb-[max(0.875rem,env(safe-area-inset-bottom))] pt-[calc(0.75rem+env(safe-area-inset-top))] transition-[transform,visibility,width] duration-200",
        "lg:visible lg:relative lg:z-40 lg:w-[248px] lg:translate-x-0 lg:overflow-visible lg:px-3 lg:transition-[width]",
        collapsed && "lg:w-[76px]",
        open ? "visible w-[min(19rem,84vw)] translate-x-0 px-3 shadow-pop" : "invisible w-[min(19rem,84vw)] -translate-x-full px-3"
      )}
    >
      {/* Marca del negocio encima de la navegación. Si hay logo subido, se
          muestra sin duplicar el nombre de empresa; el fallback conserva texto. */}
      <div className="mb-2 flex shrink-0 items-center gap-2 pt-0.5 lg:mb-4">
        <button
          onClick={onClose}
          aria-label="Cerrar el menú"
          className="order-last flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-text-3 hover:bg-accent hover:text-foreground lg:hidden"
        >
          <X className="h-5 w-5" strokeWidth={1.8} />
        </button>
        <Link
          href="/inicio"
          onClick={onClose}
          aria-label={`Ir al inicio de ${branding.name}`}
          className={cn("flex min-h-10 min-w-0 flex-1 items-center", collapsed && "lg:justify-center")}
        >
          {businessLogoUrl ? (
            <BusinessLogo
              src={businessLogoUrl}
              alt={branding.name}
              className={cn("-my-5 h-[136px] w-full object-contain object-left lg:-my-2 lg:h-[148px]", collapsed && "lg:my-0 lg:h-[100px] lg:w-[100px] lg:object-center")}
            />
          ) : (
            <span className={cn("truncate text-[13px] font-semibold text-text-2", collapsed && "lg:hidden")}>{branding.name}</span>
          )}
        </Link>
      </div>

      {/* Nav: en escritorio es la única región con scroll del lateral (ventanas
          cortas): así el logo, el avatar y la versión nunca quedan debajo del
          borde. Sin barra visible. */}
      <nav
        ref={navRef}
        onScroll={() => setTip(null)}
        onPointerMove={(e) => { if (collapsed && e.pointerType === "mouse") magnify(e.clientY); }}
        onPointerLeave={leaveNav}
        aria-label="Secciones"
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-3 [mask-image:linear-gradient(to_bottom,transparent,#000_14px,#000_calc(100%-14px),transparent)] [scrollbar-width:none] lg:py-0 lg:[mask-image:none] [&::-webkit-scrollbar]:hidden"
      >
        <div ref={contentRef} className="relative flex flex-col gap-1">
          <span ref={hoverPillRef} aria-hidden data-nav-pill="hover" className="nav-pill nav-pill--hover" />
          <span ref={activePillRef} aria-hidden data-nav-pill="active" className="nav-pill nav-pill--active" />
          {sections.map((section) => (
            <div key={section.id} data-device={sharedDevice(section.items)} className="flex flex-col gap-0.5">
              {section.label ? (
                <p
                  className={cn(
                    "px-2.5 pb-1 pt-3 text-xs lg:text-[10.5px] font-semibold uppercase tracking-[0.12em] text-text-3",
                    collapsed && "lg:hidden"
                  )}
                >
                  {section.label}
                </p>
              ) : null}
              {section.items.map((item) => (
                <div key={item.href} data-device={item.device}>
                  <NavRow
                    item={item}
                    pathname={pathname}
                    collapsed={collapsed}
                    pillReady={pillReady}
                    unread={unread}
                    projectTaskCounts={projectTaskCounts}
                    onEnter={(target, label) => { showTip(target, label); hoverRow(target); }}
                    onLeave={() => setTip(null)}
                  />
                  {item.href === "/tareas" && !collapsed ? (
                    <ProjectTaskSublist counts={projectTaskCounts} onNavigate={onClose} />
                  ) : null}
                </div>
              ))}
            </div>
          ))}
        </div>
      </nav>

      {/* Usuario: avatar elegible + cuenta. */}
      <div
        className="group relative flex shrink-0 items-center gap-2.5 border-t px-1 pt-3 lg:mt-1 lg:rounded-lg lg:border-t-0 lg:px-0 lg:py-2 lg:hover:bg-accent"
        onMouseEnter={(e) => showTip(e.currentTarget, `${userName} · cuenta y avatar`)}
        onMouseLeave={() => setTip(null)}
      >
        <button
          type="button"
          aria-label={`Cuenta y avatar de ${userName}`}
          aria-haspopup="menu"
          aria-expanded={pickerOpen}
          title={`${userName} · cuenta y avatar`}
          className="flex min-h-12 w-full min-w-0 items-center gap-2.5 rounded-lg text-left hover:bg-accent lg:hover:bg-transparent"
          onClick={() => setPickerOpen((v) => !v)}
        >
          <span
            className={cn(
              "flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-soft text-lg font-bold text-brand-text",
              collapsed && "lg:mx-auto"
            )}
          >
            {SelectedAvatarIcon ? (
              <SelectedAvatarIcon className="h-[19px] w-[19px]" strokeWidth={1.8} />
            ) : (
              <span className="text-xs">{initials(userName)}</span>
            )}
          </span>
          <span className={cn("min-w-0 flex-1", collapsed && "lg:hidden")}>
            <span className="block truncate text-[13px] font-semibold">{userName}</span>
            <span className="block truncate text-[11px] text-text-3">
              {teamRoleLabel(role)} · En línea
            </span>
          </span>
          <ChevronsUpDown aria-hidden className={cn("mr-1 h-4 w-4 shrink-0 text-text-3", collapsed && "lg:hidden")} />
        </button>

        {pickerOpen && (
          <>
            <button
              type="button"
              aria-label="Cerrar selector de avatar"
              tabIndex={-1}
              className="fixed inset-0 z-40 cursor-default"
              onClick={() => setPickerOpen(false)}
            />
            <div
              role="menu"
              aria-label="Elegir avatar"
              className={cn("absolute inset-x-0 bottom-full z-50 mb-2 rounded-xl border bg-popover p-3 shadow-pop", collapsed && "lg:right-auto lg:w-60")}
            >
              <p className="text-[11px] font-semibold uppercase tracking-wide text-text-3">Tu avatar</p>
              <div className="mt-2 grid grid-cols-5 gap-1.5">
                {AVATARS.map((option) => {
                  const AvatarIcon = option.Icon;
                  return (
                  <button
                    key={option.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={avatar === option.id}
                    aria-label={option.label}
                    title={option.label}
                    disabled={savingAvatar !== null}
                    onClick={() => void chooseAvatar(option.id)}
                    className={cn(
                      "flex h-11 items-center justify-center rounded-lg border text-text-2 transition-colors",
                      avatar === option.id
                        ? "border-brand-text bg-brand-tint"
                        : "border-border hover:bg-accent"
                    )}
                  >
                    {savingAvatar === option.id ? <span className="text-xs">…</span> : <AvatarIcon className="h-5 w-5" strokeWidth={1.8} />}
                  </button>
                  );
                })}
              </div>
              <button
                type="button"
                disabled={savingAvatar !== null}
                onClick={() => void chooseAvatar(null)}
                className="mt-2 min-h-11 w-full rounded-lg border border-border px-2 py-1.5 text-sm font-semibold lg:min-h-0 lg:text-xs text-text-2 hover:bg-accent disabled:opacity-60"
              >
                {savingAvatar === "reset" ? "Guardando…" : "Usar iniciales"}
              </button>
              <div className="my-2 h-px bg-border" />
              <p className="truncate text-xs font-semibold">{userName}</p>
              <p className="truncate text-[11px] text-text-3">
                {teamRoleLabel(role)}
              </p>
              <Link
                href="/settings"
                onClick={() => setPickerOpen(false)}
                className="mt-2 flex min-h-11 w-full items-center justify-center rounded-lg border border-border px-2 py-1.5 text-sm font-semibold lg:min-h-0 lg:text-xs hover:bg-accent"
              >
                Ajustes
              </Link>
              <button
                type="button"
                onClick={() => void logout()}
                className="mt-2 min-h-11 w-full rounded-lg border border-border px-2 py-1.5 text-sm font-semibold lg:min-h-0 lg:text-xs hover:bg-accent"
              >
                Cerrar sesión
              </button>
            </div>
          </>
        )}
      </div>

      {/* Versión del build: discreta. Con commit conocido, un clic lo muestra. */}
      {sha ? (
        <button
          type="button"
          className={cn(VERSION_CLASS, collapsed && "lg:mt-1")}
          title={`${branding.name} ${APP_VERSION}, construido del commit ${sha}`}
          onClick={() => setShowVersion((v) => !v)}
        >
          {showVersion ? versionLabel(sha) : APP_VERSION}
        </button>
      ) : (
        <p className={cn(VERSION_CLASS, collapsed && "lg:mt-1")} title={`${branding.name} ${APP_VERSION}`}>
          {APP_VERSION}
        </p>
      )}

      {/*
        Globo del renglón bajo el cursor, solo con el menú plegado. Es hijo del
        `<aside>` y no del enlace porque el `nav` es contenedor de scroll y
        recortaría lo que asoma por su derecha.
      */}
      {tip && (
        <span
          role="tooltip"
          style={{ top: tip.top }}
          className="pointer-events-none absolute left-full z-50 ml-2 hidden -translate-y-1/2 whitespace-nowrap rounded-md border bg-popover px-2 py-1 text-xs font-medium text-foreground shadow-md lg:block"
        >
          {tip.label}
        </span>
      )}
    </aside>
  );
}

/** Renglón del menú: icono, etiqueta plegable y contador de no leídos. */
function NavRow({
  item,
  pathname,
  collapsed,
  pillReady,
  unread,
  projectTaskCounts,
  onEnter,
  onLeave,
}: {
  item: NavItem;
  pathname: string;
  collapsed: boolean;
  /** La píldora deslizante ya está puesta y pinta el renglón activo. */
  pillReady: boolean;
  unread: number | null;
  projectTaskCounts: ProjectTaskCounts | null;
  onEnter: (target: HTMLElement, label: string) => void;
  onLeave: () => void;
}) {
  const active = isNavActive(pathname, item.href);
  return (
    <Link
      href={item.href}
      onClick={() => { if (pathname === item.href) window.dispatchEvent(new Event(MODULE_HOME)); }}
      className={navItemClass(active, collapsed, pillReady)}
      aria-label={item.label}
      aria-current={active ? "page" : undefined}
      onMouseEnter={(e) => onEnter(e.currentTarget, item.label)}
      onMouseLeave={onLeave}
    >
      <item.icon
        data-nav-icon
        className={cn(
          "h-6 w-6 shrink-0 transition-transform lg:h-[18px] lg:w-[18px] duration-150 ease-out",
          active ? "text-brand-text" : "text-text-3 group-hover:text-text-2"
        )}
        strokeWidth={1.8}
      />
      <span className={cn("flex-1 truncate", collapsed && "lg:hidden")}>{item.label}</span>
      {(item.badge && unread ? unread : item.taskBadge === "pending" ? projectTaskCounts?.pending : item.taskBadge === "projects" ? projectTaskCounts?.projectsWithPending : null) ? (
        <span
          className={cn(
            "flex h-6 min-w-6 items-center justify-center rounded-full bg-brand px-1.5 text-[13px] font-bold text-brand-fg lg:h-4 lg:min-w-4 lg:px-1 lg:text-[10px]",
            collapsed
              ? "lg:absolute lg:right-0.5 lg:top-0.5 lg:h-3.5 lg:min-w-3.5 lg:px-0.5 lg:text-[9px]"
              : "ml-auto"
          )}
        >
          {(() => {
            const value = item.badge ? unread : item.taskBadge === "pending" ? projectTaskCounts?.pending : projectTaskCounts?.projectsWithPending;
            return value && value > 99 ? "99+" : value;
          })()}
        </span>
      ) : null}
    </Link>
  );
}

/** Proyectos con tareas pendientes, justo debajo de «Tareas». */
function ProjectTaskSublist({
  counts,
  onNavigate,
}: {
  counts: ProjectTaskCounts | null;
  onNavigate?: () => void;
}) {
  const projects = (counts?.projects ?? [])
    .filter((project) => project.pending > 0)
    .sort((a, b) => b.pending - a.pending)
    .slice(0, 6);
  if (!projects.length) return null;
  return (
    <div className="ml-4 mt-0.5 space-y-0.5 border-l pl-2" aria-label="Tareas por proyecto">
      {projects.map((project) => (
        <Link
          key={project.projectId}
          href={`/projects?projectId=${encodeURIComponent(project.projectId)}`}
          onClick={onNavigate}
          className="flex min-h-11 items-center gap-1 rounded-md px-2 text-[15px] lg:min-h-7 lg:text-[11px] text-text-2 hover:bg-accent hover:text-foreground"
        >
          <span className="min-w-0 flex-1 truncate">{project.projectName}</span>
          <span className="shrink-0 rounded-full bg-brand-soft px-1.5 font-semibold text-brand-text">{project.pending}</span>
        </Link>
      ))}
    </div>
  );
}
